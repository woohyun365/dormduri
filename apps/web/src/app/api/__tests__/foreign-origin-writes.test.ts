import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVICE_INTRO_NOTICE_KEY } from '@repo/shared/current-user';
import { getWebEnv } from '@/config/env';
import { createBffRequest, stubJsonFetch } from '@/test/bff-route';

// A write outside the auth routes reaches the API only through forwardBffRequest, which refuses another site's request.
// Of the auth routes, the recovery address and the email finding refuse it the same way; the rest watch the origin on
// their own (docs/policies/authentication.md AU-R23).
const apiRoutes = path.join(process.cwd(), 'src/app/api');
const routes = readdirSync(apiRoutes, { recursive: true, encoding: 'utf8' })
  .map((file) => file.split(path.sep).join('/'))
  .filter(
    (file) => file.endsWith('/route.ts') && !/^auth\/(?!recovery-email\/|find-email\/)/.test(file),
  )
  .sort();

type Write = (
  request: NextRequest,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

const writes = (
  await Promise.all(
    routes.map(async (file) => {
      const route = (await import(/* @vite-ignore */ path.join(apiRoutes, file))) as Record<
        string,
        Write | undefined
      >;
      return ['POST', 'PUT', 'PATCH', 'DELETE'].flatMap((method) => {
        const write = route[method];
        return write ? [{ file, method, write }] : [];
      });
    }),
  )
).flat();

// The routes that read the body before they send it need one their contract takes.
const bodies: Record<string, unknown> = {
  'auth/find-email/code/route.ts': { email: 'roommate@example.com' },
  'auth/find-email/verify/route.ts': { email: 'roommate@example.com', code: '123456' },
  'auth/recovery-email/code/route.ts': { email: 'roommate@example.com' },
  'auth/recovery-email/route.ts': { email: 'roommate@example.com', code: '123456' },
  'chat/messages/route.ts': { targetUserId: 'user-1', body: '안녕하세요', clientMessageId: 'm-1' },
  'chat/threads/[id]/read-marker/route.ts': { lastReadMessageId: 'message-1' },
  'entry/route.ts': {
    action: 'visited',
    entryPage: 'LANDING',
    channel: 'UNKNOWN',
    linkId: null,
    reopened: false,
  },
  'legal/consents/route.ts': { documentVersionIds: ['version-1'] },
  'notices/dismissals/route.ts': { noticeId: 'notice-1' },
  'realtime/connection-failures/route.ts': { reason: 'CONNECT_TIMEOUT' },
  'users/me/nickname/check/route.ts': { nickname: '새이름' },
  'users/me/profile-basics/route.ts': { gender: 'F' },
  'users/me/onboarding/route.ts': { noticeKey: SERVICE_INTRO_NOTICE_KEY },
  'users/me/withdrawal-request/route.ts': { password: 'entered-again-1' },
};

describe('writes that refuse another origin', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the write routes', () => {
    expect(writes.map(({ file, method }) => `${method} ${file}`)).toEqual(
      expect.arrayContaining([
        'POST notices/dismissals/route.ts',
        'PATCH users/me/route.ts',
        'DELETE blocks/[targetUserId]/route.ts',
        'POST auth/find-email/code/route.ts',
        'POST auth/find-email/verify/route.ts',
        'POST auth/recovery-email/code/route.ts',
        'POST auth/recovery-email/route.ts',
        'DELETE auth/recovery-email/route.ts',
      ]),
    );
  });

  it('leaves the API call to the shared helpers', () => {
    const direct = routes.filter((file) =>
      /\bfetch\s*\(/.test(readFileSync(path.join(apiRoutes, file), 'utf8')),
    );
    expect(direct).toEqual([]);
  });

  it.each(writes)(
    '$method $file reaches the API for its own page only',
    async ({ file, method, write }) => {
      const send = async (origin: string) => {
        const fetchMock = stubJsonFetch({ success: true });
        const id = 'target-1';
        const response = await write(
          createBffRequest('/api/any', {
            method,
            headers: { Origin: origin, 'Content-Type': 'application/json' },
            body: JSON.stringify(bodies[file] ?? {}),
          }),
          { params: Promise.resolve({ id, targetUserId: id, ticketId: id, notificationId: id }) },
        );
        return { status: response.status, calls: fetchMock.mock.calls.length };
      };

      // The same request from the app's own page goes through, so only the origin stops the other one.
      expect((await send(new URL(getWebEnv().appUrl).origin)).calls).toBe(1);
      expect(await send('https://evil.example')).toEqual({ status: 403, calls: 0 });
    },
  );
});
