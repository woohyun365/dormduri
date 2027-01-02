import assert from 'node:assert/strict';
import { test } from 'vitest';

import { externalSmokeCases, runExternalSmoke } from './external-smoke.mjs';
import { normalizeUri } from './ingress-responses.mjs';
import {
  CANONICAL_HOST,
  INGRESS_SMOKE_CASES,
  PAGE_TITLES,
  PREVIOUS_COMING_SOON_SEGMENTS,
  checkResponse,
  previousTitleFormat,
} from './ingress-smoke.mjs';

// A response the way the ingress answers an expectation of the smoke table.
const COMING_SOON = {
  status: 503,
  title: PAGE_TITLES.comingSoon,
  retryAfter: '3600',
  staticPage: true,
};
function ingressAnswer(expect) {
  if (expect.closed) return { closed: true, error: 'closed' };
  const headers = { 'x-robots-tag': 'noindex', 'strict-transport-security': 'max-age=300' };
  if (expect.web)
    return { closed: false, status: 200, headers, body: '', title: '회원가입 | 돔두리' };
  if (expect.location)
    return {
      closed: false,
      status: expect.status,
      headers: { ...headers, location: expect.location },
      body: '',
      title: null,
    };
  if (expect.json !== undefined)
    return {
      closed: false,
      status: expect.status,
      headers: {
        ...headers,
        'content-type': 'application/json',
        'retry-after': expect.retryAfter,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
      body: expect.json,
      title: null,
    };
  if (expect.staticPage)
    return {
      closed: false,
      status: expect.status,
      headers: {
        ...headers,
        ...(expect.retryAfter ? { 'retry-after': expect.retryAfter } : {}),
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'content-type': 'text/html; charset=utf-8',
      },
      body: '',
      title: expect.title,
    };
  // A bare status (the encoded path guard's 400) never reaches Web.
  if (expect.status !== undefined && expect.body === undefined)
    return { closed: false, status: expect.status, headers, body: '', title: null };
  throw new Error(`no answer for ${JSON.stringify(expect)}`);
}

test('the external smoke uses the local ingress smoke table for the public host only', () => {
  for (const mode of ['serving', 'maintenance']) {
    const cases = externalSmokeCases(mode);
    assert.ok(cases.length > 0, mode);
    for (const testCase of cases) {
      assert.ok(INGRESS_SMOKE_CASES.includes(testCase), 'a case comes from the shared table');
      assert.ok(
        [CANONICAL_HOST, `www.${CANONICAL_HOST}`].includes(testCase.host ?? CANONICAL_HOST),
      );
      assert.ok(
        !testCase.path.startsWith('/.well-known/'),
        'the ACME test token exists only locally',
      );
      assert.ok(!testCase.stubOnly, 'stub-only paths need the stub Web');
    }
  }
  const serving = externalSmokeCases('serving').map(
    ({ method = 'GET', path }) => `${method} ${path}`,
  );
  for (const expected of [
    'GET /',
    'GET /privacy',
    'GET /terms',
    'GET /api/health',
    'GET /signup',
    'GET /main',
    'GET /abc',
    'POST /api/matches/requests',
  ]) {
    assert.ok(serving.includes(expected), expected);
  }
  assert.throws(() => externalSmokeCases('web-down'));
});

test('the external smoke connects to the public host name with certificate verification', async () => {
  const sent = [];
  const rows = await runExternalSmoke({
    mode: 'maintenance',
    send: async (options) => {
      sent.push(options);
      return {
        closed: false,
        status: 503,
        headers: {
          'x-robots-tag': 'noindex',
          'strict-transport-security': 'max-age=300',
          'retry-after': '3600',
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
          'content-type': 'text/html; charset=utf-8',
        },
        body: '',
        title: PAGE_TITLES.maintenance,
      };
    },
  });
  assert.ok(rows.length > 0);
  for (const options of sent) {
    assert.equal(options.address, options.host);
    assert.deepEqual(options.ports, { http: 80, https: 443 });
    assert.equal(options.verify, true);
  }
  assert.deepEqual(
    rows.filter((row) => row.problems.length),
    [],
  );
  assert.ok(
    rows.every((row) => !('address' in row)),
    'rows carry no connection address',
  );
});

// After a rollback dispatch the CD runs this smoke against the older pair, whose ingress image carries the title form
// it was built with. The external smoke takes that previous form for static pages; the local smoke (which serves the
// repository pages) does not, and a page with another screen name still fails.
test('the external smoke takes the previous static page title form of an older pair', async () => {
  const cases = externalSmokeCases('serving');
  const staticCases = cases.filter((testCase) => testCase.expect.staticPage);
  assert.ok(staticCases.length > 0);
  const staticResponse = (testCase, title) => ({
    closed: false,
    status: testCase.expect.status,
    headers: {
      'x-robots-tag': 'noindex',
      'strict-transport-security': 'max-age=300',
      ...(testCase.expect.retryAfter ? { 'retry-after': testCase.expect.retryAfter } : {}),
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'content-type': 'text/html; charset=utf-8',
    },
    body: '',
    title,
  });
  const run = (titleOf) =>
    runExternalSmoke({
      mode: 'serving',
      send: async (options) => {
        const testCase = cases.find(
          (candidate) =>
            candidate.path === options.path &&
            (candidate.method ?? 'GET') === (options.method ?? 'GET'),
        );
        return testCase?.expect.staticPage
          ? staticResponse(testCase, titleOf(testCase.expect.title))
          : { closed: true, error: 'not a static page case' };
      },
    });
  const staticRows = (rows) =>
    rows.filter((row) =>
      staticCases.some(
        (testCase) => testCase.path === row.path && (testCase.method ?? 'GET') === row.method,
      ),
    );

  for (const titleOf of [(title) => title, previousTitleFormat]) {
    const rows = staticRows(await run(titleOf));
    assert.equal(rows.length, staticCases.length);
    assert.deepEqual(
      rows.filter((row) => row.problems.length),
      [],
    );
  }
  const otherScreen = (title) =>
    title === PAGE_TITLES.maintenance ? PAGE_TITLES.notFound : PAGE_TITLES.maintenance;
  for (const titleOf of [otherScreen, (title) => previousTitleFormat(otherScreen(title))]) {
    const rows = staticRows(await run(titleOf));
    assert.ok(rows.every((row) => row.problems.some((problem) => problem.startsWith('title '))));
  }
  // An allowed path that answers 200 with a static page body in either form is still a static page.
  const webCase = cases.find((testCase) => testCase.expect.web && testCase.path === '/');
  assert.ok(webCase);
  const webResponse = (title) => ({
    closed: false,
    status: 200,
    headers: { 'x-robots-tag': 'noindex', 'strict-transport-security': 'max-age=300' },
    body: '',
    title,
  });
  for (const title of [PAGE_TITLES.unavailable, previousTitleFormat(PAGE_TITLES.unavailable)]) {
    assert.ok(
      checkResponse(webCase, webResponse(title), { previousTitleForm: true }).includes(
        'allowed path returned a static page',
      ),
      title,
    );
  }
  // The local smoke keeps the exact title of the repository page.
  const [first] = staticCases;
  assert.ok(
    checkResponse(first, staticResponse(first, previousTitleFormat(first.expect.title))).some(
      (problem) => problem.startsWith('title '),
    ),
  );
  assert.deepEqual(checkResponse(first, staticResponse(first, first.expect.title)), []);
});

// CD smokes again after a rollback to the previous pair, whose ingress may still close the screens this one opens.
// Only the external smoke takes that previous answer, and only the coming-soon page it was.
test('the external smoke takes the previous coming-soon answer on a path this ingress opens, the local smoke does not', () => {
  const opened = externalSmokeCases('serving').filter(
    (testCase) => testCase.previousExpect && testCase.expect.web,
  );
  // The notices and the help center's home and FAQ open without a login; the member's screens redirect (next test).
  assert.deepEqual(
    opened.map(({ path }) => path),
    ['/notices', '/support', '/support/faq'],
  );
  const response = (status, title, retryAfter) => ({
    closed: false,
    status,
    headers: {
      'x-robots-tag': 'noindex',
      'strict-transport-security': 'max-age=300',
      ...(retryAfter ? { 'retry-after': retryAfter } : {}),
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'content-type': 'text/html; charset=utf-8',
    },
    body: '',
    title,
  });
  const external = { previousTitleForm: true };
  for (const testCase of opened) {
    assert.deepEqual(checkResponse(testCase, response(200, '회원가입 | 돔두리')), []);
    assert.deepEqual(checkResponse(testCase, response(200, '회원가입 | 돔두리'), external), []);
    for (const title of [PAGE_TITLES.comingSoon, previousTitleFormat(PAGE_TITLES.comingSoon)])
      assert.deepEqual(checkResponse(testCase, response(503, title, '3600'), external), [], title);
    assert.notDeepEqual(
      checkResponse(testCase, response(503, PAGE_TITLES.comingSoon, '3600')),
      [],
      'the local smoke wants Web',
    );
    for (const answer of [
      response(503, PAGE_TITLES.unavailable, '60'),
      response(404, PAGE_TITLES.notFound),
      response(503, PAGE_TITLES.comingSoon, null),
    ])
      assert.notDeepEqual(checkResponse(testCase, answer, external), [], answer.title);
  }
});

// The screens after login: the smoke has no login cookie, so the Web Proxy sends them to the login screen (the Web CD
// external smoke of the fifth promotion's third pull request, #1284, expected Web 200 here and rolled back). The previous
// pair still closed them.
test('the external smoke takes the login redirect or the previous coming-soon answer on a protected screen, the local smoke only the redirect', () => {
  const protectedScreens = externalSmokeCases('serving').filter(
    (testCase) => testCase.previousExpect && testCase.expect.webRedirect,
  );
  assert.deepEqual(protectedScreens.map(({ path }) => path).sort(), [
    '/me',
    '/me/nickname',
    '/me/profile',
    '/me/profile/birth-year',
    '/me/profile/campus',
    '/me/profile/college',
    '/me/profile/gender',
    '/notifications',
    '/notifications?x=1',
    '/settings',
    '/settings/about',
    '/support/inquiries',
    '/support/inquiries/new',
    '/support/inquiries/ticket-1',
  ]);
  const response = (status, title, extra = {}) => ({
    closed: false,
    status,
    headers: {
      'x-robots-tag': 'noindex',
      'strict-transport-security': 'max-age=300',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'content-type': 'text/html; charset=utf-8',
      ...extra,
    },
    body: '',
    title,
  });
  const external = { previousTitleForm: true };
  for (const testCase of protectedScreens) {
    const next = encodeURIComponent(new URL(testCase.path, 'https://dormduri.com').pathname);
    const redirect = response(307, null, { location: `/login?next=${next}` });
    assert.equal(testCase.expect.location, `/login?next=${next}`, testCase.path);
    assert.deepEqual(checkResponse(testCase, redirect), [], testCase.path);
    assert.deepEqual(checkResponse(testCase, redirect, external), [], testCase.path);
    for (const title of [PAGE_TITLES.comingSoon, previousTitleFormat(PAGE_TITLES.comingSoon)])
      assert.deepEqual(
        checkResponse(testCase, response(503, title, { 'retry-after': '3600' }), external),
        [],
        title,
      );
    assert.notDeepEqual(
      checkResponse(testCase, response(503, PAGE_TITLES.comingSoon, { 'retry-after': '3600' })),
      [],
      'the local smoke wants the redirect',
    );
    for (const answer of [
      response(200, '계정 | 돔두리'),
      response(307, null, { location: '/login' }),
      response(307, null, { location: `https://dormduri.com/login?next=${next}` }),
      response(308, null, { location: `/login?next=${next}` }),
      response(503, PAGE_TITLES.unavailable, { 'retry-after': '60' }),
      response(404, PAGE_TITLES.notFound),
    ])
      assert.notDeepEqual(
        checkResponse(testCase, answer, external),
        [],
        `${answer.status} ${answer.headers.location}`,
      );
  }
});

// Below an opened screen this ingress answers not found, where the previous pair closed the whole segment as
// coming-soon. The fifth promotion's API CD met that ingress (API before Web) and failed on these two paths (#1278).
test('the external smoke takes the previous coming-soon answer below an opened screen, the local smoke does not', () => {
  const closedBelow = externalSmokeCases('serving').filter(
    (testCase) => testCase.previousExpect && !testCase.expect.web && !testCase.expect.webRedirect,
  );
  assert.deepEqual(closedBelow.map(({ path }) => path).sort(), [
    '/me/x',
    '/notifications/x',
    '/settings/x',
    '/support/x',
  ]);
  const external = { previousTitleForm: true };
  for (const testCase of closedBelow) {
    const notFound = ingressAnswer(testCase.expect);
    assert.deepEqual(checkResponse(testCase, notFound), []);
    assert.deepEqual(checkResponse(testCase, notFound, external), []);
    for (const title of [PAGE_TITLES.comingSoon, previousTitleFormat(PAGE_TITLES.comingSoon)])
      assert.deepEqual(
        checkResponse(testCase, ingressAnswer({ ...COMING_SOON, title }), external),
        [],
        title,
      );
    assert.notDeepEqual(
      checkResponse(testCase, ingressAnswer(COMING_SOON)),
      [],
      'the local smoke wants not found',
    );
    for (const expect of [
      { web: true },
      { ...COMING_SOON, title: PAGE_TITLES.unavailable, retryAfter: '60' },
      { ...COMING_SOON, retryAfter: null },
    ])
      assert.notDeepEqual(
        checkResponse(testCase, ingressAnswer(expect), external),
        [],
        JSON.stringify(expect),
      );
  }
});

// A previous pair's ingress (the eleventh promotion's before #1424 opened the member screens and notices, the twelfth's
// before #1437 opened the help center) closed paths in PREVIOUS_COMING_SOON_SEGMENTS as coming-soon and answered the
// rest of this table as this ingress does. The test takes the older one, which closed all of them.
// The API CD meets it when it deploys before the Web CD, and the Web CD meets it again after a rollback; the external
// smoke has to pass on it and on this ingress.
test('the external smoke passes on the previous pair ingress and on this one', async () => {
  const cases = externalSmokeCases('serving');
  const previousClosed = (testCase) =>
    (testCase.scheme ?? 'https') === 'https' &&
    (testCase.host ?? CANONICAL_HOST) === CANONICAL_HOST &&
    PREVIOUS_COMING_SOON_SEGMENTS.includes(normalizeUri(testCase.path).split('/')[1]);
  const run = (answerOf) =>
    runExternalSmoke({
      mode: 'serving',
      send: async (options) => {
        const testCase = cases.find(
          (candidate) =>
            candidate.path === options.path &&
            (candidate.method ?? 'GET') === (options.method ?? 'GET') &&
            (candidate.scheme ?? 'https') === (options.scheme ?? 'https') &&
            (candidate.host ?? CANONICAL_HOST) === options.host,
        );
        return answerOf(testCase);
      },
    });
  const failed = (rows) => rows.filter((row) => row.problems.length);
  const previousRows = await run((testCase) =>
    previousClosed(testCase) ? ingressAnswer(COMING_SOON) : ingressAnswer(testCase.expect),
  );
  assert.equal(previousRows.length, cases.length);
  assert.deepEqual(failed(previousRows), []);
  assert.ok(
    cases.filter((testCase) => previousClosed(testCase) && testCase.expect.status !== 503).length >=
      10,
    'the previous pair answers the newly opened screens and the paths below them differently',
  );
  assert.deepEqual(failed(await run((testCase) => ingressAnswer(testCase.expect))), []);
});

// The previous form is the one the ingress images recorded before the `돔두리 | <화면>` titles carry: the static page
// titles up to that change, with the same screen names. A renamed screen or another title form breaks rollback to those
// images, so change this list only together with a way back to the recorded older pairs.
test('the previous static page title form is the one the recorded older ingress images carry', () => {
  assert.deepEqual(
    [
      PAGE_TITLES.comingSoon,
      PAGE_TITLES.maintenance,
      PAGE_TITLES.notFound,
      PAGE_TITLES.unavailable,
    ].map(previousTitleFormat),
    [
      '돔두리 — 준비 중',
      '돔두리 — 점검 중',
      '돔두리 — 페이지를 찾을 수 없어요',
      '돔두리 — 잠시 문제가 있어요',
    ],
  );
  assert.throws(
    () => previousTitleFormat('돔두리 — 점검 중'),
    /is not in the "돔두리 \| <화면>" form/u,
  );
  assert.throws(
    () => previousTitleFormat('점검 중 | 돔두리'),
    /is not in the "돔두리 \| <화면>" form/u,
  );
});

// In maintenance the BFF answers JSON; the previous ingress gave it the maintenance page. The external smoke may meet
// either ingress, and takes the page on the BFF paths alone. The screens never answer JSON.
test('in maintenance the external smoke takes the JSON or the previous page on the BFF paths, and only the page elsewhere', () => {
  const cases = externalSmokeCases('maintenance');
  const bff = cases.filter((testCase) => testCase.path.startsWith('/api'));
  const screens = cases.filter((testCase) => testCase.path === '/');
  assert.ok(bff.some((testCase) => testCase.method === 'POST') && screens.length === 1);
  const external = { previousTitleForm: true };
  const json = ingressAnswer({
    status: 503,
    json: '{"status":"maintenance"}',
    retryAfter: '3600',
  });
  const page = ingressAnswer(screens[0].expect);
  for (const testCase of bff.filter(({ path }) => path === '/api' || path.startsWith('/api/'))) {
    assert.deepEqual(checkResponse(testCase, json, external), [], testCase.path);
    assert.deepEqual(checkResponse(testCase, page, external), [], testCase.path);
    assert.notDeepEqual(checkResponse(testCase, page), [], 'the local smoke runs this ingress');
    assert.notDeepEqual(checkResponse(testCase, { ...json, status: 200 }, external), []);
  }
  assert.deepEqual(checkResponse(screens[0], page, external), []);
  assert.notDeepEqual(checkResponse(screens[0], json, external), []);
});
