import assert from 'node:assert/strict';
import { test } from 'vitest';

import { externalSmokeCases, runExternalSmoke } from './external-smoke.mjs';
import {
  CANONICAL_HOST,
  INGRESS_SMOKE_CASES,
  PAGE_TITLES,
  checkResponse,
  previousTitleFormat,
} from './ingress-smoke.mjs';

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
    'POST /api/reports',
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

// CD smokes again after a rollback to the previous pair, whose ingress may still close the Auth screens this one opens.
// Only the external smoke takes that previous answer, and only the coming-soon page it was.
test('the external smoke takes the previous coming-soon answer on a path this ingress opens, the local smoke does not', () => {
  const opened = externalSmokeCases('serving').filter((testCase) => testCase.previousExpect);
  assert.deepEqual(opened.map(({ path }) => path).sort(), [
    '/account',
    '/account/delete',
    '/account/devices',
    '/account/password',
    '/login',
    '/password-reset',
    '/reconsent',
    '/signup',
  ]);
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
