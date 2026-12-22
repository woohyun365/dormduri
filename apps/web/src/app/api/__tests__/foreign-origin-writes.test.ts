import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SERVICE_INTRO_NOTICE_KEY } from '@repo/shared/current-user';
import { getWebEnv } from '@/config/env';
import { createBffRequest, stubJsonFetch } from '@/test/bff-route';

// A write outside the auth routes reaches the API only through forwardBffRequest, which refuses another site's request.
// The auth routes watch the origin on their own (docs/policies/authentication.md AU-R23).
const apiRoutes = path.join(process.cwd(), 'src/app/api');
const routes = readdirSync(apiRoutes, { recursive: true, encoding: 'utf8' })
  .filter((file) => path.basename(file) === 'route.ts' && !file.startsWith(`auth${path.sep}`))
  .map((file) => file.split(path.sep).join('/'))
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
  'chat/messages/route.ts': { targetUserId: 'user-1', body: '안녕하세요', clientMessageId: 'm-1' },
  'chat/threads/[id]/read-marker/route.ts': { lastReadMessageId: 'message-1' },
  'legal/consents/route.ts': { documentVersionIds: ['version-1'] },
  'notices/dismissals/route.ts': { noticeId: 'notice-1' },
  'realtime/connection-failures/route.ts': { reason: 'CONNECT_TIMEOUT' },
  'users/me/nickname/check/route.ts': { nickname: '새이름' },
  'users/me/onboarding/route.ts': { noticeKey: SERVICE_INTRO_NOTICE_KEY },
};

describe('writes outside the auth routes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('finds the write routes', () => {
    expect(writes.map(({ file, method }) => `${method} ${file}`)).toEqual(
      expect.arrayContaining([
        'POST notices/dismissals/route.ts',
        'PATCH users/me/route.ts',
        'DELETE blocks/[targetUserId]/route.ts',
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
