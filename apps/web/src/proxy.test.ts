import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind } from '@repo/legal-contract';
import { LEGAL_VERSION_CHECK_HEADER } from '@/legal/api/legal-version-address.server';
import { AUTH_ARRIVAL_PATH, LOGIN_RETURN_PATH_ROOTS } from '@/screens/auth';
import { normalizeLoginRedirectTarget } from '@/screens/auth/login';
import { config, proxy } from './proxy';

// The API check itself has its own tests (src/legal/api/legal-version-address.server.test.ts).
const versionCheck = vi.hoisted(() => ({ checkLegalVersion: vi.fn() }));
vi.mock('@/legal/api/legal-version-address.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/legal/api/legal-version-address.server')>()),
  checkLegalVersion: versionCheck.checkLegalVersion,
}));

// NextResponse.next({ request: { headers } }) hands the page these request headers.
function forwardedMarker(response: Response): string | null {
  return response.headers.get(`x-middleware-request-${LEGAL_VERSION_CHECK_HEADER}`);
}

// The help center and the notices open without a login; of the help center the member's inquiries do not.
const openRoots: readonly string[] = ['/notices', '/support'];
const protectedRoots = [
  ...LOGIN_RETURN_PATH_ROOTS.filter((root) => !openRoots.includes(root)),
  '/support/inquiries',
];

beforeEach(() => {
  versionCheck.checkLegalVersion.mockReset();
});

describe('proxy route/session boundary', () => {
  it('auth route는 client session resolve가 authoritative redirect를 결정하도록 통과시킨다', async () => {
    const response = await proxy(
      new NextRequest('http://localhost/login', {
        headers: { Cookie: 'auth-token=opaque-session' },
      }),
    );

    expect(response.headers.get('location')).toBeNull();
  });

  // A public page as the other auth pages are: on the matcher, and never sent to the login.
  it.each(['', 'auth-token=opaque-session'])(
    '이메일 찾기는 로그인 없이 열린다(cookie %j)',
    async (cookie) => {
      const response = await proxy(
        new NextRequest('http://localhost/find-email', { headers: { Cookie: cookie } }),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
      expect(config.matcher).toContain('/find-email');
    },
  );

  // The protected screens are on the login screen's `next` allow list, so a member comes back to the screen.
  it.each([...protectedRoots, '/main/roommates', '/account/password', '/support/inquiries/t-1'])(
    'auth transport가 없는 사용자가 %s에 접근하면 돌아올 화면을 next에 담아 /login으로 이동한다',
    async (pathname) => {
      const response = await proxy(new NextRequest(`http://localhost${pathname}?tab=1`));

      const location = new URL(response.headers.get('location') ?? '');
      expect(location.pathname).toBe('/login');
      expect(location.searchParams.get('next')).toBe(pathname);
    },
  );

  it.each(['/support', '/support/faq?category=SEASON', '/support/faq/f1'])(
    '고객센터 홈과 FAQ(%s)는 로그인 없이 연다',
    async (address) => {
      const response = await proxy(new NextRequest(`http://localhost${address}`));

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
    },
  );

  // The two sides keep the rule apart: what proxy sends is what the login screen takes back whole.
  it.each([
    [
      '?category=APPEAL&appeal=REPORT_RESULT&related=r-1&faq=f1',
      '?category=APPEAL&appeal=REPORT_RESULT&related=r-1&faq=f1',
    ],
    ['?utm=x&faq=f1&category=SEASON', '?category=SEASON&faq=f1'],
    ['?category=BUG&category=OTHER&related=%2Fmain&faq=', ''],
    ['?category=BUG%26x%3D1&faq=f1', '?faq=f1'],
    ['', ''],
  ])('작성 주소의 query %s는 %s로 next에 남아 로그인 뒤 그대로 돌아온다', async (sent, kept) => {
    const response = await proxy(new NextRequest(`http://localhost/support/inquiries/new${sent}`));

    const next = new URL(response.headers.get('location') ?? '').searchParams.get('next');
    expect(next).toBe(`/support/inquiries/new${kept}`);
    expect(normalizeLoginRedirectTarget(next)).toBe(next);
  });

  it('auth cookie가 있으면 dependency 확인 없이 protected route를 client shell까지 통과시킨다', async () => {
    const response = await proxy(
      new NextRequest('http://localhost/main', {
        headers: { Cookie: '__Host-auth-renewal-token=opaque-renewal' },
      }),
    );

    expect(response.headers.get('location')).toBeNull();
  });

  // AU-R164: the inbox is closed to a suspended or banned member, so a request with the mark their login left starts as the
  // restriction's page at the address asked for. The page's own check decides what follows.
  const drawnInstead = (response: Response) => {
    const target = response.headers.get('x-middleware-rewrite');
    return target === null ? null : new URL(target).pathname;
  };
  const sent = (path: string, cookie: string) =>
    proxy(new NextRequest(`http://localhost${path}`, { headers: { Cookie: cookie } }));

  it.each(['auth-token=opaque-session', 'auth-renewal-token=opaque-renewal'])(
    '정지 표시가 로그인 cookie(%s)와 함께 오면 알림함 주소에서 정지 안내 화면을 그린다',
    async (login) => {
      const response = await sent('/notifications', `${login}; auth-restricted=1`);
      expect(drawnInstead(response)).toBe('/restricted');
      expect(response.headers.get('location')).toBeNull();
    },
  );

  it('정지 표시가 없거나 다른 화면이면 그 화면을 그대로 연다', async () => {
    expect(drawnInstead(await sent('/notifications', 'auth-token=opaque-session'))).toBeNull();
    for (const path of ['/support/inquiries', '/restricted', '/settings', '/main']) {
      const response = await sent(path, 'auth-token=opaque-session; auth-restricted=1');
      expect(drawnInstead(response), path).toBeNull();
      expect(response.headers.get('location'), path).toBeNull();
    }
  });

  it('로그인 cookie 없이 남은 정지 표시는 쓰지 않고 로그인 화면으로 보낸다', async () => {
    const response = await sent('/notifications', 'auth-restricted=1');
    expect(drawnInstead(response)).toBeNull();
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe('/login');
  });

  // The landing introduces the service to a visitor; a signed-in member stays inside it (Owner 2026-12-18).
  it.each([
    'auth-token=opaque-session',
    'auth-renewal-token=opaque-renewal',
    '__Host-auth-token=opaque-session',
    '__Host-auth-renewal-token=opaque-renewal',
  ])('auth cookie(%s)가 있으면 랜딩 대신 도착 경로로 임시 이동한다', async (cookie) => {
    const response = await proxy(
      new NextRequest('http://localhost/?from=share', { headers: { Cookie: cookie } }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`http://localhost${AUTH_ARRIVAL_PATH}`);
  });

  it.each([undefined, 'theme=dark'])(
    'auth cookie가 없으면(%s) 랜딩을 그대로 연다',
    async (cookie) => {
      const response = await proxy(
        new NextRequest('http://localhost/', { headers: cookie ? { Cookie: cookie } : {} }),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('location')).toBeNull();
    },
  );

  it('랜딩과 보호 화면은 proxy를 거치고 공지 화면과 고객센터 홈·FAQ는 거치지 않는다', () => {
    expect(config.matcher).toContain('/');
    for (const root of protectedRoots) {
      expect(config.matcher).toContain(`${root}/:path*`);
    }
    for (const root of openRoots) expect(config.matcher).not.toContain(`${root}/:path*`);
  });

  it.each([
    ['/terms?version=2026-01-01', LegalDocumentKind.TERMS_OF_SERVICE, '2026-01-01'],
    ['/privacy?version=next', LegalDocumentKind.PRIVACY_POLICY, 'next'],
    ['/terms?version=', LegalDocumentKind.TERMS_OF_SERVICE, ''],
  ])(
    '없는 판 주소 %s는 page가 그리기 전에 404로 정하고 page에 없는 판이라고 넘긴다 (#1018)',
    async (address, kind, version) => {
      versionCheck.checkLegalVersion.mockResolvedValue('missing');

      const response = await proxy(new NextRequest(`http://localhost${address}`));

      expect(versionCheck.checkLegalVersion).toHaveBeenCalledWith(kind, version);
      expect(response.status).toBe(404);
      expect(forwardedMarker(response)).toBe('missing');
      expect(response.headers.get('location')).toBeNull();
    },
  );

  it('같은 이름의 query가 여럿이면 page처럼 목록으로 넘긴다', async () => {
    versionCheck.checkLegalVersion.mockResolvedValue('missing');

    await proxy(new NextRequest('http://localhost/terms?version=2026-06-22&version=2026-11-20'));

    expect(versionCheck.checkLegalVersion).toHaveBeenCalledWith(
      LegalDocumentKind.TERMS_OF_SERVICE,
      ['2026-06-22', '2026-11-20'],
    );
  });

  it('API가 답하지 않은 판 주소는 status를 정하지 않고 page에 보관본으로 답하라고 넘긴다', async () => {
    for (const answer of [Promise.resolve('unanswered'), Promise.reject(new Error('env'))]) {
      versionCheck.checkLegalVersion.mockReturnValueOnce(answer);

      const response = await proxy(new NextRequest('http://localhost/privacy?version=2026-06-22'));

      expect(response.status).toBe(200);
      expect(forwardedMarker(response)).toBe('unanswered');
    }
  });

  it('있는 판 주소는 그대로 page에 맡기고, 요청이 보낸 같은 header는 지운다', async () => {
    versionCheck.checkLegalVersion.mockResolvedValue('published');

    const response = await proxy(
      new NextRequest('http://localhost/privacy?version=2026-06-22', {
        headers: { [LEGAL_VERSION_CHECK_HEADER]: 'missing' },
      }),
    );

    expect(response.status).toBe(200);
    expect(forwardedMarker(response)).toBeNull();
    expect(response.headers.get('x-middleware-override-headers') ?? '').not.toContain(
      LEGAL_VERSION_CHECK_HEADER,
    );
  });

  it('client 이동의 RSC 요청과 판 주소가 아닌 법적 문서 요청은 API에 묻지 않고, 요청이 보낸 header는 지운다', async () => {
    for (const request of [
      new NextRequest('http://localhost/terms?version=2026-01-01', {
        headers: { rsc: '1', [LEGAL_VERSION_CHECK_HEADER]: 'missing' },
      }),
      new NextRequest('http://localhost/terms', {
        headers: { [LEGAL_VERSION_CHECK_HEADER]: 'missing' },
      }),
    ]) {
      const response = await proxy(request);

      expect(response.status).toBe(200);
      expect(forwardedMarker(response)).toBeNull();
      expect(response.headers.get('x-middleware-override-headers') ?? '').not.toContain(
        LEGAL_VERSION_CHECK_HEADER,
      );
    }
    expect(versionCheck.checkLegalVersion).not.toHaveBeenCalled();
  });

  // A query condition does not match an empty value (`?version=`), so the legal routes take every request: the
  // request's own mark is dropped wherever the page reads one.
  it('법적 문서는 query 조건 없이 모든 요청이 proxy를 거친다', () => {
    for (const source of ['/terms', '/privacy']) {
      expect(config.matcher).toContain(source);
    }
    expect(config.matcher.filter((entry) => typeof entry !== 'string')).toEqual([]);
  });
});
