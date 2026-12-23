import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isValidElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { LandingScreen } from '@/screens/landing';
import { LANDING_FAQ_TIMEOUT_MS } from '@/support/server/landingFaq';

// The `/` route reads the legal revision notices (D-LU17) and the landing's questions per request. The notices' loader
// (apps/web/src/legal/api), the service's answer to the questions and Next's request values are mocked here (vi.mock is
// hoisted above the imports).
const request = vi.hoisted(() => ({
  loadLegalRevisionNotices: vi.fn(),
  connection: vi.fn(async () => undefined),
  order: [] as string[],
}));
vi.mock('@/legal/api/legal-document.server', () => ({
  loadLegalRevisionNotices: (...args: unknown[]) => {
    request.order.push('loader');
    return request.loadLegalRevisionNotices(...args);
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: () => {
    request.order.push('connection');
    return request.connection();
  },
}));

const { default: Home } = await import('./page');

const notice: LegalRevisionNotice = {
  kind: LegalDocumentKind.PRIVACY_POLICY,
  versionKey: '2026-12-21',
  status: 'scheduled',
  appliesFrom: '2026-12-21',
  appliesUntil: null,
  changeSummary: '변경 요약',
  consentRequired: false,
};

const question = {
  id: 'f1',
  category: 'ACCOUNT',
  question: '누가 가입할 수 있나요?',
  answer: '재학생',
};
const faqAnswer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const readFaq = vi.fn<typeof fetch>();

async function landingProps() {
  const element = await Home();
  expect(isValidElement(element)).toBe(true);
  expect((element as { type: unknown }).type).toBe(LandingScreen);
  return (
    element as {
      props: { revisionNotices?: readonly LegalRevisionNotice[]; faqs?: readonly unknown[] };
    }
  ).props;
}

const readAppSource = (relativePath: string) =>
  readFileSync(path.join(process.cwd(), 'src', 'app', relativePath), 'utf8');

describe('public landing route boundary', () => {
  beforeEach(() => {
    request.loadLegalRevisionNotices.mockReset();
    request.loadLegalRevisionNotices.mockResolvedValue({ status: 'unavailable' });
    request.order.length = 0;
    readFaq.mockReset();
    readFaq.mockImplementation(async () => {
      request.order.push('faq');
      return faqAnswer({ items: [question] });
    });
    vi.stubGlobal('fetch', readFaq);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const pageSource = readAppSource('page.tsx');

  it('root route는 Landing 화면 계층의 공개 entry만 렌더링한다', () => {
    const screenImports = [...pageSource.matchAll(/from\s+['"](@\/screens\/[^'"]*)['"]/g)].map(
      ([, specifier]) => specifier,
    );

    expect(screenImports).toEqual(['@/screens/landing']);
    expect(pageSource).toMatch(/<LandingScreen\s*\/?/);
  });

  describe('revision notices (D-LU17)', () => {
    it('reads the revision notices at request time and passes them to the landing (D-LU17)', async () => {
      request.loadLegalRevisionNotices.mockResolvedValue({
        status: 'published',
        data: { notices: [notice] },
      });

      expect((await landingProps()).revisionNotices).toEqual([notice]);
      // connection() first: the route is rendered per request and the build never reads the API
      // (Next.js 16.4 connection, no force-dynamic export).
      expect(request.order).toEqual(['connection', 'loader', 'faq']);
    });

    it('cuts the revision notices read short so a stalled API does not hold the landing (D-LU17)', async () => {
      request.loadLegalRevisionNotices.mockResolvedValue({ status: 'unavailable' });
      await landingProps();

      // Only the landing line reads with a short timeout; the document pages keep the loader's own
      // timeout. The landing draws only an API answer, so it keeps no copy and serves none.
      const [options] = request.loadLegalRevisionNotices.mock.calls.at(-1) ?? [];
      expect(options).toEqual({ timeoutMs: expect.any(Number), lastSuccess: 'none' });
      expect((options as { timeoutMs: number }).timeoutMs).toBeLessThanOrEqual(500);
    });

    it('renders the landing without the band when the notices cannot be read (D-LU17)', async () => {
      request.loadLegalRevisionNotices.mockResolvedValue({ status: 'unavailable' });
      expect((await landingProps()).revisionNotices).toEqual([]);

      // A kept copy has no check time on the landing and may name a version already in force.
      request.loadLegalRevisionNotices.mockResolvedValue({
        status: 'last-success',
        data: { notices: [notice] },
        checkedAt: '2026-11-25T09:30:00.000Z',
      });
      expect((await landingProps()).revisionNotices).toEqual([]);
    });
  });

  describe('questions', () => {
    it("reads the questions published for the landing without the visitor's login", async () => {
      expect((await landingProps()).faqs).toEqual([question]);

      const [url, init] = readFaq.mock.calls[0] ?? [];
      const { pathname, search } = new URL(String(url));
      expect(`${pathname}${search}`).toBe('/api/support/faq?surface=LANDING');
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
    });

    it('draws the landing without questions when the service refuses, fails or answers another shape', async () => {
      const failures: (() => Promise<Response>)[] = [
        async () => faqAnswer({ code: 'INTERNAL' }, 503),
        async () => Promise.reject(new TypeError('offline')),
        async () => faqAnswer({ items: [{ id: 'f1' }] }),
      ];
      for (const failure of failures) {
        readFaq.mockImplementation(failure);
        expect((await landingProps()).faqs).toEqual([]);
      }
    });

    it('draws the landing without questions when the server settings cannot be read', async () => {
      // The production runtime asks for WEB_APP_URL, so reading the settings throws here.
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('WEB_APP_URL', '');
      expect((await landingProps()).faqs).toEqual([]);
      expect(readFaq).not.toHaveBeenCalled();
    });

    it('stops waiting for a stalled service within half a second', async () => {
      vi.useFakeTimers();
      readFaq.mockImplementation(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      );

      expect(LANDING_FAQ_TIMEOUT_MS).toBeLessThanOrEqual(500);
      const drawn = landingProps();
      await vi.advanceTimersByTimeAsync(LANDING_FAQ_TIMEOUT_MS);
      expect((await drawn).faqs).toEqual([]);
    });
  });
});
