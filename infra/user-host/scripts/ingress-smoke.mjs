#!/usr/bin/env node
// User host ingress image smoke(원본 표: ingress-responses.json, 사람용 사본은 infra/user-host/README.md '경로와 응답').
// ingress image를 build해 로컬 Docker에서 띄우고, 경로·method·mode(정상·Web 무응답·점검)별로 status·<title>·header를
// 단언한다. 세 503 화면은 status가 같아 `nginx -t`만으로는 어느 화면이 나가는지 알 수 없으므로 실제 응답을 본다. 결과 표는
// evidence로도 쓴다.
// smoke network는 운영 Web transit과 같은 고정 subnet·주소(compose-contract WEB_TRANSIT)라 private listener의 listen·allow
// 주소를 그대로 시험한다. 같은 subnet을 쓰는 다른 local network(user host rehearsal)가 떠 있으면 network 생성이 실패한다.
// private listener(stub Web에서만 확인): Web 주소만 받고, 같은 network의 다른 주소와 API network의 peer는 403,
// API가 없으면 JSON 503, API stub이 있으면 forwarding header를 지우고 보내며 `/internal/`(대소문자 무관)은 닫는다. 그 stub이 떠
// 있는 동안 공개 host의 실시간 socket 경로도 API로 가는지 본다(PUBLIC_API_SMOKE_CASES). 끝에 접속
// log 행에 원 client 주소·query string·referer가 없는지, error log(stderr)에 요청 문맥 줄이 없는지 본다.
//
// Web은 기본으로 stub(`X-Powered-By`를 붙임)이다. stub은 Web Proxy가 로그인 없는 요청을 로그인 화면으로 보내는 경로
// (apps/web/src/proxy.ts에서 읽은 규칙, web-routes.mjs readWebProxyRedirect)에 실제 Web처럼 307을 내고 그 밖은 200이다.
// `--web-image=<로컬 image>`를 주면 그 Web image를 운영 compose(infra/user-host/compose.yml)를 render한 Web environment 그대로
// 띄운다. Web은 바깥 경로가 없는 network에만 있다(운영 Sentry로 보내지 못함). `--ingress-image=<로컬 image>`를 주면 ingress image를
// build하지 않고 그 image를 쓴다(Web CD가 push 전에 방금 build한 쌍으로 돌린다). node 내장 module만 쓴다(runtime gate에는 package 설치가 없다).
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

import { resolveArtifactPath } from '../../../scripts/artifacts/paths.mjs';
import {
  loadImageInventory,
  resolveImageReference,
} from '../../tooling/scripts/artifacts/image-inventory.mjs';
import { buildComposeArgs, loadComposeInventory } from '../../tooling/scripts/compose/profile.mjs';
import { USER_HOST_RENDER_ENVIRONMENT, WEB_TRANSIT } from './compose-contract.mjs';
import { readWebProxyRedirect } from './web-routes.mjs';

const defaultRepoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const CANONICAL_HOST = 'dormduri.com';
// 화면 제목의 원본은 정적 화면 파일의 <title>이다. smoke와 배포 document의 내부 smoke(ssm-document.test가 대조)가 이것을 쓴다.
export const PAGE_FILES = Object.freeze({
  comingSoon: 'coming-soon.html',
  maintenance: 'maintenance.html',
  unavailable: 'unavailable.html',
  notFound: 'not-found.html',
  tooManyRequests: 'too-many-requests.html',
});
export function readPageTitles(repoRoot = defaultRepoRoot) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(PAGE_FILES).map(([key, file]) => {
        const html = readFileSync(resolve(repoRoot, 'infra/user-host/ingress/html', file), 'utf8');
        const titles = [...html.matchAll(/<title>([^<]*)<\/title>/gu)];
        if (titles.length !== 1) throw new Error(`${file} must have exactly one <title>`);
        return [key, titles[0][1]];
      }),
    ),
  );
}
export const PAGE_TITLES = readPageTitles();
// 지금 정적 page 제목(`돔두리 | <화면>`) 앞의 형식(`돔두리 — <화면>`). production에 기록된 이전 쌍의 ingress image가 이 형식을
// 담는다. 지금 형식이 바뀌면 여기서 멈춰, 새 형식으로 바꾼 뒤에도 이전 쌍으로 되돌릴 수 있는지 다시 보게 한다.
export function previousTitleFormat(title) {
  const match = /^돔두리 \| (.+)$/u.exec(title);
  if (!match) throw new Error(`static page title is not in the "돔두리 | <화면>" form: ${title}`);
  return `돔두리 — ${match[1]}`;
}
const STUB_TITLE = 'stub web';
const LABEL = 'dormduri.local.created-by=user-host-ingress-smoke';

const page = (title, status, retryAfter) => ({ status, title, retryAfter, staticPage: true });
// 직전 쌍(설정·내 정보·알림함·공지 또는 고객센터를 열기 전 ingress)이 그 조각 전체를 '준비 중'으로 닫던 경로 조각. 이 ingress는 그 안의 화면만
// 연다. CD는 API를 Web보다 먼저 배포하고 Web rollback 뒤에도 외부 smoke를 돌아 그 ingress를 만날 수 있으므로, 이 조각 안에서 지금
// '준비 중'이 아닌 공개 경로는 그 응답(previousExpect)도 받는다(ingress-responses.test.mjs가 빠짐없이 붙었는지 본다). production
// 기록의 직전 쌍도 이 화면들을 연 판이 되면 이 목록과 previousExpect를 함께 지운다.
export const PREVIOUS_COMING_SOON_SEGMENTS = Object.freeze([
  'me',
  'notices',
  'notifications',
  'settings',
  'support',
]);
const previousComingSoon = () => page(PAGE_TITLES.comingSoon, 503, '3600');
// BFF `/api/**`: 공개 API 주소가 없으므로 Web·API에 보내지 않고 JSON '준비 중' 503으로 끝낸다.
const jsonComingSoon = () => ({
  status: 503,
  json: '{"status":"coming-soon"}',
  retryAfter: '3600',
});
// 연 BFF 경로와 점검 mode의 `/api/**`에 nginx가 대신 내는 JSON(proxy-bff.conf·json-answer.conf).
const jsonAnswer = (status, value, retryAfter = null) => ({
  status,
  json: JSON.stringify({ status: value }),
  retryAfter,
});
// client_max_body_size(1m)를 1 byte 넘는 Content-Length. nginx는 본문을 기다리지 않고 거절한다.
export const OVERSIZED_CONTENT_LENGTH = 1024 * 1024 + 1;
// 접속 log 판정에 쓰는 referer. log 행에 나오면 안 된다.
export const LOG_PROBE_REFERER = 'https://referer.invalid/from?token=probe';
// sameAs: Web이 그 경로와 같은 page를 내야 한다(stub Web은 받은 URI를 X-Stub-Uri로 돌려준다).
const web = (sameAs) => ({ status: 200, web: true, ...(sameAs ? { sameAs } : {}) });
// Web Proxy가 로그인 cookie 없는 요청을 로그인 화면으로 보내는 보호 화면: 307과 `/login?next=<요청 pathname>`(query는 넘기지
// 않는다, Next.js는 같은 origin redirect를 상대 경로로 낸다). 고객센터 작성 주소만 정해 둔 query를 더 담으므로 그 case는 남을
// query(keptQuery)를 손으로 적는다. 이 기대값은 손으로 쓰고, ingress-responses.test.mjs가 proxy.ts에서
// 읽은 규칙(web-routes.mjs webProxyRedirect)과 대조한다. 보호 경로가 늘거나 줄면 그 test가 이 표를 고치게 한다.
export const loginRedirect = (path, keptQuery = '') => ({
  status: 307,
  webRedirect: true,
  location: `/login?next=${encodeURIComponent(new URL(path, 'http://web.invalid').pathname + keptQuery)}`,
});

// 경로별 기대값. mode: serving(Web 응답), rate-limit(한 주소가 렌더 경로 요청 한도를 넘김), web-down(Web 무응답),
// maintenance(점검 flag). 기대값은 원본 표(ingress-responses.json) 행과 ingress-responses.test.mjs가 대조한다.
export const INGRESS_SMOKE_CASES = Object.freeze([
  ...['/', '/terms'].map((path) => ({ mode: 'serving', path, expect: web() })),
  { mode: 'serving', path: '/privacy', headers: { Referer: LOG_PROBE_REFERER }, expect: web() },
  // 법적 문서의 판 목록. 직전 쌍의 ingress는 이 주소에 '찾을 수 없음'을 내므로 stub에서만 본다.
  ...['/privacy/versions', '/terms/versions'].map((path) => ({
    mode: 'serving',
    path,
    expect: web(),
    stubOnly: true,
  })),
  ...[
    '/_next/static/chunks/app.js',
    '/_next/image?url=%2F_next%2Fstatic%2Fmedia%2Fa.png&w=640&q=75',
    '/robots.txt',
    '/sitemap.xml',
    '/icon.png',
  ].map((path) => ({ mode: 'serving', path, expect: web(), stubOnly: true })),
  // nginx는 부호화된 slash·dot segment를 풀어 `/`로 판정한다. Web도 `/`를 받아 Landing을 내야 한다.
  ...['/notices/..%2F', '/notices/%2e%2e/', '/signup/..%2F'].map((path) => ({
    mode: 'serving',
    path,
    expect: web('/'),
  })),
  // decode 뒤 제어·공백 문자나 `%`·`?`가 남는 경로는 Web 요청 줄을 바꿀 수 있으므로 nginx가 400으로 끝낸다.
  ...[
    '/_next/static/x%20HTTP/1.1%0d%0aX-Injected:%20yes%0d%0aX:%20y',
    '/_next/static/%252e%252e/%252e%252e/x',
    '/_next/static/a%3Fb',
  ].map((path) => ({ mode: 'serving', path, expect: { status: 400, notWeb: true } })),
  // Auth 화면. 로그인 전 화면은 Web page다.
  ...['/login', '/password-reset', '/signup'].map((path) => ({
    mode: 'serving',
    path,
    expect: web(),
  })),
  // 로그인 뒤 화면은 smoke가 로그인 cookie 없이 부르므로 Web Proxy가 로그인 화면으로 보낸다(다섯째 승격 셋째 PR #1284의 Web CD
  // 외부 smoke가 이 다섯을 200으로 기대해 막혔다). query가 붙어도 이 화면들의 `next`에는 pathname만 간다.
  ...[
    '/account',
    '/account/delete',
    '/account/devices',
    '/account/password',
    '/reconsent',
    '/account?x=1',
  ].map((path) => ({ mode: 'serving', path, expect: loginRedirect(path) })),
  // 신고·제재 기록과 차단 관리. 직전 쌍의 ingress에는 없던 경로라 외부 smoke는 그 '찾을 수 없음'도 받는다(previousNotFound). 그래서 이
  // 넷이 실제로 열렸는지는 이 smoke의 로컬 실행과 Web CD의 push 전 image 실행이 본다. production 기록의 직전 쌍도 이 화면을 연 판이
  // 되면 표시를 지운다. 신고 하나·조치 하나(접두)는 같은 표시를 늘리지 않으려고 stub에서만 본다.
  ...[
    '/account/blocks',
    '/account/records',
    '/account/records/measures',
    '/account/records/reports',
  ].map((path) => ({
    mode: 'serving',
    path,
    expect: loginRedirect(path),
    previousNotFound: true,
  })),
  ...['/account/records/measures/sanction.1', '/account/records/reports/report-1'].map((path) => ({
    mode: 'serving',
    path,
    expect: loginRedirect(path),
    stubOnly: true,
  })),
  // 정지된 회원의 안내와 탈퇴 요청. 복구 이메일처럼 표시를 늘리지 않으려고 stub에서만 본다(직전 쌍의 ingress는 '찾을 수 없음').
  ...['/restricted', '/restricted/withdrawal'].map((path) => ({
    mode: 'serving',
    path,
    expect: loginRedirect(path),
    stubOnly: true,
  })),
  // 이메일 찾기. 로그인 없이 열린다. 직전 쌍의 ingress에는 없던 경로라 위 넷과 같은 표시를 붙인다.
  { mode: 'serving', path: '/find-email', expect: web(), previousNotFound: true },
  // 설정·내 정보·알림함·공지. 직전 쌍의 ingress는 이 경로를 아직 '준비 중'으로 닫았으므로(PREVIOUS_COMING_SOON_SEGMENTS), 직전 쌍이
  // 떠 있을 수 있는 외부 smoke만 그 응답(previousExpect)도 받는다(checkResponse). 공지는 로그인 없이 열리고 나머지는 로그인
  // 화면으로 간다. 공지 상세(접두)는 운영에 있는 공지 id를 알 수 없어 stub에서만 본다.
  {
    mode: 'serving',
    path: '/notices',
    expect: web(),
    previousExpect: previousComingSoon(),
  },
  {
    mode: 'serving',
    path: '/notices/notice-1',
    expect: web(),
    previousExpect: previousComingSoon(),
    stubOnly: true,
  },
  ...[
    '/me',
    '/me/nickname',
    '/me/profile',
    '/me/profile/birth-year',
    '/me/profile/campus',
    '/me/profile/college',
    '/me/profile/gender',
    '/notifications',
    '/settings',
    '/settings/about',
    '/notifications?x=1',
  ].map((path) => ({
    mode: 'serving',
    path,
    expect: loginRedirect(path),
    previousExpect: previousComingSoon(),
  })),
  // 복구 이메일. 직전 쌍의 ingress는 이 주소에 '준비 중'이나 '찾을 수 없음'을 낼 수 있어, 표시를 늘리지 않으려고 stub에서만 본다.
  {
    mode: 'serving',
    path: '/settings/recovery-email',
    expect: loginRedirect('/settings/recovery-email'),
    previousExpect: previousComingSoon(),
    stubOnly: true,
  },
  // 고객센터. 홈과 FAQ는 로그인 없이 열리고 내 문의·작성·상세는 로그인 화면으로 간다. 작성 주소는 분류·이의·대상 query를 가진 채
  // 돌아온다. 질문 하나(접두)는 운영에 있는 질문 id를 알 수 없고 query가 남는 규칙은 Web test가 보므로, 둘은 stub에서만 본다.
  ...['/support', '/support/faq'].map((path) => ({
    mode: 'serving',
    path,
    expect: web(),
    previousExpect: previousComingSoon(),
  })),
  {
    mode: 'serving',
    path: '/support/faq/faq-1',
    expect: web(),
    previousExpect: previousComingSoon(),
    stubOnly: true,
  },
  ...['/support/inquiries', '/support/inquiries/new', '/support/inquiries/ticket-1'].map(
    (path) => ({
      mode: 'serving',
      path,
      expect: loginRedirect(path),
      previousExpect: previousComingSoon(),
    }),
  ),
  {
    mode: 'serving',
    path: '/support/inquiries/new?category=APPEAL&appeal=SANCTION&related=sanction.1&x=1',
    expect: loginRedirect(
      '/support/inquiries/new',
      '?category=APPEAL&appeal=SANCTION&related=sanction.1',
    ),
    previousExpect: previousComingSoon(),
    stubOnly: true,
  },
  // 연 화면이 부르는 BFF(정확 경로와 기기 하나 끝내기, 알림·공지·신고·조치·차단·문의 하나의 접두). 실제 Web은 API 응답(인증 실패 등)을 넘기므로 stub에서만 본다.
  ...[
    { path: '/api/auth/session/resolve' },
    { path: '/api/auth/sessions' },
    { method: 'POST', path: '/api/auth/sessions/revoke-others' },
    { method: 'POST', path: '/api/auth/login' },
    { method: 'DELETE', path: '/api/auth/sessions/session-1' },
    { path: '/api/auth/recovery-email' },
    { method: 'POST', path: '/api/auth/recovery-email' },
    { method: 'DELETE', path: '/api/auth/recovery-email' },
    { method: 'POST', path: '/api/auth/recovery-email/code' },
    { method: 'POST', path: '/api/auth/find-email/code' },
    { method: 'POST', path: '/api/auth/find-email/verify' },
    { method: 'POST', path: '/api/legal/consents' },
    { path: '/api/legal/consents/pending' },
    { path: '/api/legal/documents/active-bundle?x=1' },
    { path: '/api/users/me' },
    { method: 'PATCH', path: '/api/users/me' },
    { method: 'POST', path: '/api/users/me/nickname/check' },
    { path: '/api/users/me/profile-basics' },
    { method: 'PATCH', path: '/api/users/me/profile-basics' },
    { path: '/api/notifications?filter=ALL' },
    { path: '/api/notifications/unread-count' },
    { method: 'POST', path: '/api/notifications/notification-1/read' },
    { method: 'POST', path: '/api/notifications/read-all' },
    { path: '/api/notices?limit=20' },
    { path: '/api/notices/notice-1' },
    { path: '/api/notices/banner' },
    { path: '/api/notices/dismissals' },
    { method: 'POST', path: '/api/notices/dismissals' },
    { path: '/api/reports?progress=OPEN&limit=50' },
    { path: '/api/reports/report-1' },
    { path: '/api/enforcements?status=ACTIVE&limit=50' },
    { path: '/api/enforcements/sanction.1' },
    { method: 'POST', path: '/api/entry' },
    { path: '/api/records/summary' },
    { path: '/api/records/years' },
    { path: '/api/blocks' },
    { method: 'DELETE', path: '/api/blocks/user-1' },
    { path: '/api/support/faq' },
    { path: '/api/support/tickets?limit=3' },
    { method: 'POST', path: '/api/support/tickets' },
    { path: '/api/support/tickets/ticket-1' },
    { method: 'POST', path: '/api/support/tickets/ticket-1/messages' },
    { method: 'POST', path: '/api/support/tickets/hide' },
    { method: 'POST', path: '/api/notifications/hide' },
    { method: 'POST', path: '/api/realtime/tickets' },
    { method: 'POST', path: '/api/realtime/connection-failures' },
  ].map((request) => ({ mode: 'serving', ...request, expect: web(), stubOnly: true })),
  // 연 BFF에 Web으로 보내지 않는 요청(경로 guard, 본문 크기 상한)을 보내면 nginx 기본 화면이 아니라 JSON으로 거절한다. Web에 닿지
  // 않는지를 stub이 보이고, 직전 쌍은 nginx 기본 응답을 내므로 외부 smoke에서는 보지 않는다.
  {
    mode: 'serving',
    path: '/api/auth/sessions/a%3Fb',
    expect: jsonAnswer(400, 'bad-request'),
    stubOnly: true,
  },
  {
    mode: 'serving',
    method: 'POST',
    path: '/api/auth/login',
    contentLength: OVERSIZED_CONTENT_LENGTH,
    expect: jsonAnswer(413, 'too-large'),
    stubOnly: true,
  },
  // 브라우저는 HTTP/2로 부른다. 본문 상한의 답은 두 protocol에서 갈릴 수 있어(conf.d/dormduri.conf bff-too-large) 따로 본다.
  {
    mode: 'serving',
    method: 'POST',
    path: '/api/auth/login',
    http2: true,
    contentLength: OVERSIZED_CONTENT_LENGTH,
    expect: jsonAnswer(413, 'too-large'),
    stubOnly: true,
  },
  ...['/main', '/main/chat'].map((path) => ({
    mode: 'serving',
    path,
    expect: page(PAGE_TITLES.comingSoon, 503, '3600'),
  })),
  // API 단계에도 공개 API 주소는 없다(production-api-baseline D-AB1). api-cd 외부 smoke가 API health 경로도 본다(D-AB12).
  // 연 BFF 밖의 `/api/**`(닫은 Auth BFF 둘, 없는 Auth 경로, 열지 않은 법적 문서·회원 정보 BFF와 끝 slash
  // 포함)는 그대로 JSON '준비 중'이다.
  ...[
    '/api',
    '/api/health',
    '/api/auth',
    '/api/auth/dev-users',
    '/api/auth/renew-session',
    '/api/auth/unknown',
    '/api/legal/consents/',
    '/api/legal/documents/privacy',
    '/api/matches/requests?x=1',
    '/api/realtime',
    '/api/realtime/tickets/x',
    '/api/records',
    '/api/support',
    '/api/users/me/onboarding',
  ].map((path) => ({
    mode: 'serving',
    path,
    expect: jsonComingSoon(),
  })),
  { mode: 'serving', method: 'POST', path: '/api/matches/requests', expect: jsonComingSoon() },
  // cron 합성 로그인 점검의 강제 실패 경로(auth-smoke.mjs FORCED_FAILURE_PATH)는 route가 없어 Auth를 연 뒤에도 닫힘 응답이다.
  {
    mode: 'serving',
    method: 'POST',
    path: '/api/auth/synthetic-check-forced-failure',
    expect: jsonComingSoon(),
  },
  // 실시간 socket은 API로 바로 간다. 여기서는 API가 없으므로 JSON 503이고, API가 있을 때는 PUBLIC_API_SMOKE_CASES가 본다. 운영에는
  // API가 떠 있어 답이 다르므로 외부 smoke에서는 보지 않는다.
  {
    mode: 'serving',
    path: '/socket.io/?EIO=4&transport=websocket',
    expect: jsonAnswer(503, 'unavailable'),
    stubOnly: true,
  },
  { mode: 'serving', path: '/apix', expect: page(PAGE_TITLES.notFound, 404, null) },
  {
    mode: 'serving',
    method: 'PUT',
    path: '/main',
    expect: page(PAGE_TITLES.comingSoon, 503, '3600'),
  },
  // 화면은 정확 경로만 열었으므로(공지·신고·조치·질문·문의 하나 제외) 그 조각 아래 다른 경로는 nginx '찾을 수 없음'이다. 직전 쌍은 이번에 여는 조각
  // 전체를 '준비 중'으로 닫았으므로 외부 smoke는 그 응답도 받는다.
  ...['/me/x', '/notifications/x', '/settings/x', '/support/x'].map((path) => ({
    mode: 'serving',
    path,
    expect: page(PAGE_TITLES.notFound, 404, null),
    previousExpect: previousComingSoon(),
  })),
  ...[
    '/signup/x',
    '/account/x',
    '/account/blocks/x',
    '/account/records/x',
    '/restricted/x',
    '/abc',
    '/loginx',
    '/privacy/x',
    '/socket.io',
    '/socket.io/x',
    '/socket.io/%2e%2e/internal/metrics',
    '/__pages/coming-soon.html',
  ].map((path) => ({
    mode: 'serving',
    path,
    expect: page(PAGE_TITLES.notFound, 404, null),
  })),
  { mode: 'serving', method: 'POST', path: '/abc', expect: page(PAGE_TITLES.notFound, 404, null) },
  {
    mode: 'serving',
    host: `www.${CANONICAL_HOST}`,
    path: '/terms?x=1',
    expect: { status: 301, location: `https://${CANONICAL_HOST}/terms?x=1` },
  },
  {
    mode: 'serving',
    scheme: 'http',
    path: '/privacy?x=1',
    expect: { status: 301, location: `https://${CANONICAL_HOST}/privacy?x=1` },
  },
  {
    mode: 'serving',
    scheme: 'http',
    path: '/.well-known/acme-challenge/smoke-token',
    expect: { status: 200, body: 'smoke-acme' },
  },
  { mode: 'serving', scheme: 'http', host: 'unknown.invalid', path: '/', expect: { closed: true } },
  { mode: 'serving', scheme: 'tls', host: 'unknown.invalid', path: '/', expect: { closed: true } },
  // burst: 429가 나올 때까지 같은 주소에서 차례로 보낸다(burstUntilLimited). 받은 수가 한도 값의 범위인지도 본다(checkBurst).
  // 실제 Web image에는 수백 번 렌더를 시키지 않도록 stub에서만 본다.
  {
    mode: 'rate-limit',
    path: '/privacy',
    burst: true,
    expect: page(PAGE_TITLES.tooManyRequests, 429, '10'),
    stubOnly: true,
  },
  // 렌더 경로 한도에 걸린 주소도 정적 경로는 그대로 Web에서 받는다.
  ...['/_next/static/chunks/app.js', '/robots.txt'].map((path) => ({
    mode: 'rate-limit',
    path,
    expect: web(),
    stubOnly: true,
  })),
  ...['/', '/privacy'].map((path) => ({
    mode: 'web-down',
    path,
    expect: page(PAGE_TITLES.unavailable, 503, '60'),
  })),
  // cookie가 있어 저장한 화면을 쓰지 않는 요청도 같은 화면을 받는다.
  {
    mode: 'web-down',
    path: '/',
    headers: { Cookie: 'probe=1' },
    expect: page(PAGE_TITLES.unavailable, 503, '60'),
  },
  { mode: 'web-down', method: 'POST', path: '/', expect: page(PAGE_TITLES.unavailable, 503, '60') },
  // Web 무응답은 nginx가 upstream 오류 줄을 쓰려는 자리다. query·referer를 붙여 error log 판정(checkErrorLog)의 입력으로 쓴다.
  {
    mode: 'web-down',
    path: '/privacy?probe=1',
    headers: { Referer: LOG_PROBE_REFERER },
    expect: page(PAGE_TITLES.unavailable, 503, '60'),
  },
  { mode: 'web-down', path: '/signup', expect: page(PAGE_TITLES.unavailable, 503, '60') },
  // BFF를 부르는 것은 화면 code라서 Web 무응답도 JSON이다.
  ...[
    { path: '/api/notifications/unread-count' },
    { method: 'POST', path: '/api/auth/login' },
    { method: 'PATCH', path: '/api/users/me' },
  ].map((request) => ({
    mode: 'web-down',
    ...request,
    expect: jsonAnswer(503, 'unavailable', '60'),
  })),
  { mode: 'web-down', path: '/main', expect: page(PAGE_TITLES.comingSoon, 503, '3600') },
  { mode: 'web-down', method: 'POST', path: '/api/matches/requests', expect: jsonComingSoon() },
  { mode: 'web-down', path: '/abc', expect: page(PAGE_TITLES.notFound, 404, null) },
  ...['/', '/privacy', '/signup', '/abc', '/apix', '/_next/static/chunks/app.js'].map((path) => ({
    mode: 'maintenance',
    path,
    expect: page(PAGE_TITLES.maintenance, 503, '3600'),
  })),
  // 점검 mode의 `/api/**`는 연 BFF인지와 상관없이 JSON이다. 직전 쌍의 ingress는 이 경로에도 '점검 중' 화면을 냈으므로 외부 smoke는
  // 그 응답(previousExpect)도 받는다. production 기록의 직전 쌍도 이 JSON을 내는 판이 되면 previousExpect를 지운다.
  ...[
    { path: '/api' },
    { path: '/api/auth/session/resolve' },
    { method: 'POST', path: '/api/auth/login' },
    { path: '/api/health' },
  ].map((request) => ({
    mode: 'maintenance',
    ...request,
    expect: jsonAnswer(503, 'maintenance', '3600'),
    previousExpect: page(PAGE_TITLES.maintenance, 503, '3600'),
  })),
  {
    mode: 'maintenance',
    scheme: 'http',
    path: '/.well-known/acme-challenge/smoke-token',
    expect: { status: 200, body: 'smoke-acme' },
  },
]);

// previousTitleForm: 이전 쌍이 떠 있을 수 있는 production 외부 smoke만 켠다. 정적 page 제목을 지금 형식과 이전
// 형식(previousTitleFormat) 둘 다 받고, case에 previousExpect가 있으면 직전 ingress가 그 경로에 내던 응답도, previousNotFound가
// 있으면 그 경로가 없던 직전 ingress의 '찾을 수 없음'도 받는다. local smoke는 지금 저장소의 ingress와 page를 띄우므로 지금 기대만
// 받는다.
export function checkResponse(testCase, response, { previousTitleForm = false } = {}) {
  const problems = expectationProblems(testCase, testCase.expect, response, previousTitleForm);
  const previousExpect =
    testCase.previousExpect ??
    (testCase.previousNotFound ? page(PAGE_TITLES.notFound, 404, null) : undefined);
  if (!problems.length || !previousTitleForm || !previousExpect) return problems;
  const previous = expectationProblems(testCase, previousExpect, response, true);
  return previous.length ? problems : [];
}

function expectationProblems(testCase, expect, response, previousTitleForm) {
  const staticTitles = (title) =>
    previousTitleForm ? [title, previousTitleFormat(title)] : [title];
  const problems = [];
  if (expect.closed) {
    if (!response.closed) problems.push(`expected a closed connection, got ${response.status}`);
    return problems;
  }
  if (response.closed) return [`connection closed: ${response.error}`];
  if (response.status !== expect.status)
    problems.push(`status ${response.status} != ${expect.status}`);
  const headers = response.headers;
  if (headers['x-robots-tag'] !== 'noindex') problems.push('missing X-Robots-Tag: noindex');
  if (headers['x-powered-by'] !== undefined) problems.push('X-Powered-By reached the client');
  if (
    testCase.scheme !== 'http' &&
    !/^max-age=\d+$/u.test(headers['strict-transport-security'] ?? '')
  ) {
    problems.push('missing Strict-Transport-Security');
  }
  if (expect.location && headers.location !== expect.location) {
    problems.push(`location ${headers.location} != ${expect.location}`);
  }
  if (expect.body !== undefined && response.body.trim() !== expect.body)
    problems.push('unexpected body');
  if (expect.json !== undefined) {
    if (response.body !== expect.json) problems.push(`body ${response.body} != ${expect.json}`);
    if (!/^application\/json\b/iu.test(headers['content-type'] ?? ''))
      problems.push(`content-type ${headers['content-type']}`);
    if ((headers['retry-after'] ?? null) !== expect.retryAfter)
      problems.push(`Retry-After ${headers['retry-after']} != ${expect.retryAfter}`);
    if (headers['cache-control'] !== 'no-store') problems.push('JSON answer is cacheable');
    if (headers['x-content-type-options'] !== 'nosniff') problems.push('missing nosniff');
    if (headers['x-stub-uri'] !== undefined) problems.push('request reached Web');
  }
  if (expect.web && response.title === null) problems.push('Web response has no <title>');
  if (expect.web && Object.values(PAGE_TITLES).flatMap(staticTitles).includes(response.title)) {
    problems.push('allowed path returned a static page');
  }
  if (expect.notWeb && headers['x-stub-uri'] !== undefined) problems.push('request reached Web');
  if (
    expect.sameAs &&
    headers['x-stub-uri'] !== undefined &&
    headers['x-stub-uri'] !== expect.sameAs
  ) {
    problems.push(`Web received ${headers['x-stub-uri']} instead of ${expect.sameAs}`);
  }
  if (expect.staticPage) {
    if (!staticTitles(expect.title).includes(response.title))
      problems.push(`title ${response.title} != ${expect.title}`);
    if ((headers['retry-after'] ?? null) !== expect.retryAfter) {
      problems.push(`Retry-After ${headers['retry-after']} != ${expect.retryAfter}`);
    }
    if (headers['cache-control'] !== 'no-store') problems.push('static page is cacheable');
    if (!/^default-src 'none';/u.test(headers['content-security-policy'] ?? '')) {
      problems.push('static page has no restrictive CSP');
    }
    if (!/^text\/html; charset=utf-8$/iu.test(headers['content-type'] ?? '')) {
      problems.push(`content-type ${headers['content-type']}`);
    }
  }
  return problems;
}

// 렌더 경로 요청 한도(D-LC17)의 값. 원본은 ingress 설정이고, smoke는 burst 판정 범위를 그 값으로 정한다.
export function readRenderLimit(repoRoot = defaultRepoRoot) {
  const ingress = (path) =>
    readFileSync(resolve(repoRoot, 'infra/user-host/ingress', path), 'utf8');
  const rate =
    /^limit_req_zone \$binary_remote_addr zone=dormduri_rendered:\S+ rate=(\d+)r\/s;$/mu.exec(
      ingress('conf.d/dormduri.conf'),
    );
  const burst = /^limit_req zone=dormduri_rendered burst=(\d+) nodelay;$/mu.exec(
    ingress('snippets/limit-rendered.conf'),
  );
  if (!rate || !burst) throw new Error('the render limit values are not in the ingress config');
  return { ratePerSecond: Number(rate[1]), burst: Number(burst[1]) };
}
// burst를 보내기 전·뒤에 기다리는 시간: 앞 요청이 채운 칸이 모두 빌 때까지(burst ÷ 초당 수)에 1초를 더한다. ingress-config
// test가 이 값이 설정 값의 비우는 시간보다 긴지 본다.
export const RENDER_LIMIT_DRAIN_MS = 11_000;
// 429가 이 수 안에 나오지 않으면 한도가 없는 것으로 본다.
export const RENDER_BURST_MAX_REQUESTS = 400;

// 같은 주소에서 차례로 보내 처음 429가 나오면 멈춘다. 200이 아닌 다른 응답도 멈춘다.
async function burstUntilLimited(testCase, ports) {
  const started = performance.now();
  let accepted = 0;
  let response = null;
  for (let sent = 0; sent < RENDER_BURST_MAX_REQUESTS; sent += 1) {
    response = await request({ ...testCase, ports });
    if (response.closed || response.status !== 200) break;
    accepted += 1;
  }
  return {
    response,
    limited: response?.status === 429,
    accepted,
    elapsedMs: Math.round(performance.now() - started),
  };
}

// nginx는 첫 요청과 burst만큼을 바로 받고, 그동안 지난 시간만큼 초당 수로 칸을 비운다. 그래서 429 전 받은 수는 burst + 1 이상,
// burst + 1 + 지난 시간의 몫(반올림 여유 2) 이하다.
export function checkBurst({ limited, accepted, elapsedMs }, limit) {
  if (!limited) return [`no 429 after ${accepted} accepted requests`];
  const least = limit.burst + 1;
  const most = least + Math.floor((elapsedMs * limit.ratePerSecond) / 1000) + 2;
  if (accepted < least) return [`429 after ${accepted} accepted requests, fewer than ${least}`];
  if (accepted > most)
    return [`429 after ${accepted} accepted requests in ${elapsedMs} ms, more than ${most}`];
  return [];
}

function docker(args, { allowFailure = false, input } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', input });
  if (result.status !== 0 && !allowFailure) {
    throw new Error(
      `docker ${args.slice(0, 2).join(' ')} failed: ${(result.stderr || result.stdout).trim()}`,
    );
  }
  return result;
}

function writeSelfSignedCertificate(directory) {
  const result = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '2',
      '-subj',
      `/CN=${CANONICAL_HOST}`,
      '-addext',
      `subjectAltName=DNS:${CANONICAL_HOST},DNS:www.${CANONICAL_HOST}`,
      '-keyout',
      join(directory, 'privkey.pem'),
      '-out',
      join(directory, 'fullchain.pem'),
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(`openssl failed: ${result.stderr}`);
}

function prepareHostDirectories(repoRoot) {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-ingress-smoke-'));
  const directories = {
    root,
    tls: join(root, 'tls'),
    acme: join(root, 'acme'),
    mode: join(root, 'mode'),
    stub: join(root, 'stub'),
  };
  for (const directory of Object.values(directories)) mkdirSync(directory, { recursive: true });
  mkdirSync(join(directories.acme, '.well-known/acme-challenge'), { recursive: true });
  writeFileSync(join(directories.acme, '.well-known/acme-challenge/smoke-token'), 'smoke-acme\n');
  writeSelfSignedCertificate(directories.tls);
  // stub Web: 받은 URI를 X-Stub-Uri로 돌려주고 X-Powered-By를 붙인다. 로그인 cookie 없는 요청이 Web Proxy의 보호 경로면
  // proxy.ts에서 읽은 규칙(web-routes.mjs를 함께 mount)대로 307과 Location을 내고, 그 밖은 200 page다. node라 private listener
  // probe도 이 container 안 fetch로 한다(운영 Web container와 같은 자리).
  writeFileSync(
    join(directories.stub, 'web.mjs'),
    [
      `import http from 'node:http';`,
      `import { webProxyRedirect } from './web-routes.mjs';`,
      `const rules = ${JSON.stringify(readWebProxyRedirect(repoRoot))};`,
      `let answers = 0;`,
      // 다음 답을 정하는 자리. 저장하는 요청은 방문자의 header를 Web에 넘기지 않으므로 container 안에서 따로 정한다(setStub).
      `let next = {};`,
      `http.createServer((req, res) => {`,
      `  if (req.url.startsWith('/__stub?')) {`,
      `    next = Object.fromEntries(new URL(req.url, 'http://stub').searchParams);`,
      `    res.end('set');`,
      `    return;`,
      `  }`,
      `  res.setHeader('X-Powered-By', 'stub-web');`,
      `  res.setHeader('X-Stub-Uri', req.url);`,
      // 답마다 다른 번호: 같은 번호의 답이 다시 오면 ingress가 저장해 둔 답이다(storedAnswerChecks).
      `  res.setHeader('X-Stub-Answer', String((answers += 1)));`,
      `  res.setHeader('X-Stub-Encoding', req.headers['accept-encoding'] ?? 'none');`,
      `  res.setHeader('Cache-Control', 'private, no-store');`,
      `  res.setHeader('Server-Timing', 'sentry-trace;desc="probe"');`,
      `  res.setHeader('X-Stub-Visitor', req.headers['x-stub-visitor'] ?? 'none');`,
      `  res.setHeader('X-Stub-Received', encodeURIComponent(JSON.stringify(req.headers)));`,
      `  if (next.cookie) res.setHeader('Set-Cookie', 'probe=1');`,
      `  if (next.status) res.statusCode = Number(next.status);`,
      `  const location = req.headers.cookie ? null : webProxyRedirect(rules, req.url);`,
      `  if (location) {`,
      `    res.writeHead(307, { Location: location });`,
      `    res.end();`,
      `    return;`,
      `  }`,
      `  res.setHeader('Content-Type', 'text/html');`,
      `  res.end('<!doctype html><title>${STUB_TITLE}</title>');`,
      `}).listen(3000);`,
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(directories.stub, 'web-routes.mjs'),
    readFileSync(resolve(repoRoot, 'infra/user-host/scripts/web-routes.mjs')),
  );
  // API stub: 받은 URI와 forwarding header를 돌려준다(빈 header는 nginx가 내보내지 않는다).
  writeFileSync(
    join(directories.stub, 'api.conf'),
    `server {\n  listen 4000;\n  location / {\n    add_header X-Stub-Uri $request_uri always;\n    add_header X-Stub-Forwarded-For "$http_x_forwarded_for" always;\n    add_header X-Stub-Real-Ip "$http_x_real_ip" always;\n    add_header X-Stub-Forwarded "$http_forwarded" always;\n    add_header X-Stub-Cookie "$http_cookie" always;\n    add_header X-Stub-Authorization "$http_authorization" always;\n    add_header X-Stub-Origin "$http_origin" always;\n    default_type application/json;\n    return 200 '{"stub":"api"}';\n  }\n}\n`,
  );
  // The ingress runs as uid 101 inside the container, so the bind-mounted test files must be world-readable.
  for (const directory of [
    root,
    ...Object.values(directories),
    join(directories.acme, '.well-known'),
    join(directories.acme, '.well-known/acme-challenge'),
  ]) {
    chmodSync(directory, 0o755);
  }
  for (const file of [
    'tls/privkey.pem',
    'tls/fullchain.pem',
    'acme/.well-known/acme-challenge/smoke-token',
    'stub/web.mjs',
    'stub/web-routes.mjs',
    'stub/api.conf',
  ]) {
    chmodSync(join(root, file), 0o644);
  }
  return directories;
}

// HTTP/2 요청 하나. Content-Length와 보내는 본문 길이가 다르면 nginx가 protocol 오류로 끝내므로 본문을 그 길이로 보낸다. 서버가 본문을
// 다 받기 전에 답하고 stream을 끝낼 수 있어, 답을 받은 뒤의 stream 오류는 보지 않는다.
function requestHttp2({ host, path, method, port, address, verify, contentLength }) {
  return new Promise((resolveResponse) => {
    const session = http2.connect(`https://${address}:${port}`, {
      servername: host,
      rejectUnauthorized: verify,
    });
    const finish = (response) => {
      session.destroy();
      resolveResponse(response);
    };
    const fail = (error) => finish({ closed: true, error: error.code ?? error.message });
    session.once('error', fail);
    const sendsBody = method !== 'GET';
    const stream = session.request(
      {
        ':method': method,
        ':path': path,
        ':authority': host,
        ...(sendsBody
          ? { 'content-type': 'application/json', 'content-length': String(contentLength) }
          : {}),
      },
      { endStream: !sendsBody },
    );
    let headers = null;
    let body = '';
    const answer = () => {
      const { ':status': status, ...rest } = headers;
      finish({
        closed: false,
        status,
        headers: rest,
        body,
        title: /<title>([^<]*)<\/title>/u.exec(body)?.[1] ?? null,
      });
    };
    stream.setEncoding('utf8');
    stream.setTimeout(15000, () => fail(new Error('timeout')));
    stream.once('response', (received) => {
      headers = received;
    });
    stream.on('data', (chunk) => {
      body += chunk;
    });
    stream.once('end', () => (headers ? answer() : fail(new Error('no response'))));
    stream.on('error', (error) => (headers ? answer() : fail(error)));
    if (sendsBody) stream.end(Buffer.alloc(contentLength, ' '));
  });
}

// local smoke는 loopback으로 연결하고 인증서를 검증하지 않는다(시험 인증서). CD 외부 smoke는 address를 그 host 이름으로,
// ports를 80·443으로 주고 verify로 인증서를 검증한다.
export function request({
  scheme = 'https',
  host = CANONICAL_HOST,
  path,
  method = 'GET',
  ports,
  address = '127.0.0.1',
  verify = false,
  headers: extraHeaders = {},
  contentLength = 2,
  http2: overHttp2 = false,
  agent,
  body: sentBody,
}) {
  if (overHttp2)
    return requestHttp2({ host, path, method, port: ports.https, address, verify, contentLength });
  return new Promise((resolveResponse) => {
    if (scheme === 'tls') {
      const socket = tls.connect({
        host: address,
        port: ports.https,
        servername: host,
        rejectUnauthorized: verify,
      });
      socket.setTimeout(5000);
      socket.once('secureConnect', () => {
        socket.destroy();
        resolveResponse({ closed: false, status: 'handshake' });
      });
      socket.once('error', (error) =>
        resolveResponse({ closed: true, error: error.code ?? error.message }),
      );
      socket.once('timeout', () => {
        socket.destroy();
        resolveResponse({ closed: true, error: 'timeout' });
      });
      return;
    }
    const client = scheme === 'http' ? http : https;
    const req = client.request(
      {
        host: address,
        port: scheme === 'http' ? ports.http : ports.https,
        method,
        path,
        servername: host,
        rejectUnauthorized: verify,
        agent,
        headers: {
          Host: host,
          ...extraHeaders,
          ...(method === 'GET'
            ? {}
            : { 'Content-Type': 'application/json', 'Content-Length': String(contentLength) }),
        },
        timeout: 15000,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () =>
          resolveResponse({
            closed: false,
            status: res.statusCode,
            headers: res.headers,
            body,
            title: /<title>([^<]*)<\/title>/u.exec(body)?.[1] ?? null,
          }),
        );
      },
    );
    req.on('error', (error) =>
      resolveResponse({ closed: true, error: error.code ?? error.message }),
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (method !== 'GET') req.write('{}');
    req.end(sentBody);
  });
}

async function waitForIngress(ports) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const response = await request({ path: '/abc', ports });
    if (!response.closed) return;
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error('ingress did not accept HTTPS requests within 30 seconds');
}

// /proc/net/route에 기본 경로(Destination 00000000)가 있는지. 표 머리줄이 없으면 읽지 못한 것이라 멈춘다.
export function hasDefaultRoute(routes) {
  const [header, ...rows] = routes.trim().split('\n');
  if (!/^Iface\s+Destination\s/u.test(header)) throw new Error('unexpected /proc/net/route output');
  return rows.some((row) => row.trim().split(/\s+/u)[1] === '00000000');
}

function publishedPort(container, port) {
  const output = docker(['port', container, `${port}/tcp`])
    .stdout.trim()
    .split('\n')[0];
  return Number(output.slice(output.lastIndexOf(':') + 1));
}

// container 안 node fetch로 private listener에 요청한다(배포 document의 host 안 smoke와 같은 방식). 연결이 안 되면 status null.
const PROBE_SCRIPT = `
const [target, path, extra] = process.argv.slice(1);
fetch("http://" + target + ":8081" + path, { headers: JSON.parse(extra), signal: AbortSignal.timeout(10000) })
  .then(async (response) => console.log(JSON.stringify({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })))
  .catch((error) => console.log(JSON.stringify({ status: null, headers: {}, body: "", error: String(error.cause?.code ?? error.message) })));
`;
function probePrivate(container, target, path, extraHeaders = {}) {
  const raw = docker(
    ['exec', container, 'node', '-e', PROBE_SCRIPT, target, path, JSON.stringify(extraHeaders)],
    { allowFailure: true },
  ).stdout.trim();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = { status: null, headers: {}, body: '', error: raw };
  }
  const headers = parsed.headers;
  return {
    raw,
    status: parsed.status,
    contentType: headers['content-type'] ?? null,
    stubUri: headers['x-stub-uri'] ?? null,
    forwardedFor: headers['x-stub-forwarded-for'] || null,
    realIp: headers['x-stub-real-ip'] || null,
    body: parsed.body.trim(),
  };
}

function privateRow(path, response, problems) {
  return {
    mode: 'serving',
    scheme: 'private',
    method: 'GET',
    path,
    status: response.status ?? 'closed',
    pass: problems.length === 0,
    problems,
  };
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ingress resolver는 결과를 10초 cache한다(valid=10s). API container를 띄우거나 내린 직후의 창은 재시도로 기다린다.
async function probeUntil(container, target, path, accept, extraHeaders = {}) {
  let response;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    response = probePrivate(container, target, path, extraHeaders);
    if (accept(response)) return response;
    await sleep(1000);
  }
  return response;
}

// private listener(8081) 경로별 기대값. 목록 순서대로 보낸다. from: 요청을 보내는 container(web: Web 주소, webPeer: 같은 Web
// transit의 다른 주소, apiPeer: API transit의 peer). api: 그때 API container(none: 아직 없음, stub: API stub이 뜸, stopped: stub을
// 내린 뒤, 이 순서로만 바뀐다). api 상태가 바뀐 뒤 첫 요청은 ingress resolver cache(valid=10s)가 끝날 때까지 다시 보낸다.
// 기대값은 원본 표(ingress-responses.json)의 private 행과 ingress-responses.test.mjs가 대조한다.
const PRIVATE_LEGAL_PATH = '/api/legal/documents/active-bundle';
const API_UNAVAILABLE = { status: 503, json: '{"status":"unavailable"}' };
const INTERNAL_CLOSED = { status: 404, json: '{"status":"not-found"}' };
export const PRIVATE_LISTENER_SMOKE_CASES = Object.freeze([
  { from: 'web', api: 'none', path: PRIVATE_LEGAL_PATH, expect: API_UNAVAILABLE },
  { from: 'web', api: 'none', path: '/__ingress/health', expect: { status: 204 } },
  // API 운영 경로는 대소문자를 바꿔도 ingress가 닫는다(API router는 대소문자를 구분하지 않는다).
  ...['/internal/metrics', '/INTERNAL/metrics'].map((path) => ({
    from: 'web',
    api: 'none',
    path,
    expect: INTERNAL_CLOSED,
  })),
  // 같은 Web network의 다른 주소와 API network의 peer: 403(본문을 API로 보내지 않는다).
  ...['webPeer', 'apiPeer'].map((from) => ({
    from,
    api: 'none',
    path: PRIVATE_LEGAL_PATH,
    expect: { status: 403 },
  })),
  // API stub이 뜨면 그리로 보낸다. Web이 보낸 X-Forwarded-For는 Web 주소를 덧붙이지 않고 그대로 넘기고(#1137, Web BFF가 단일
  // IP만 보낸다), 보내지 않았으면 만들지 않으며, 다른 client 주소 header는 지운다. `/internal/`은 여전히 ingress가 닫는다.
  {
    from: 'web',
    api: 'stub',
    path: PRIVATE_LEGAL_PATH,
    headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Real-IP': '203.0.113.9' },
    expect: { status: 200, api: true, forwardedFor: '203.0.113.9' },
  },
  {
    from: 'web',
    api: 'stub',
    path: PRIVATE_LEGAL_PATH,
    headers: { 'X-Forwarded-For': '2001:db8::9' },
    expect: { status: 200, api: true, forwardedFor: '2001:db8::9' },
  },
  { from: 'web', api: 'stub', path: PRIVATE_LEGAL_PATH, expect: { status: 200, api: true } },
  ...['/internal/metrics', '/Internal/Metrics'].map((path) => ({
    from: 'web',
    api: 'stub',
    path,
    expect: INTERNAL_CLOSED,
  })),
  // API를 내리면(API maintenance) 다시 JSON 503이다.
  { from: 'web', api: 'stopped', path: PRIVATE_LEGAL_PATH, expect: API_UNAVAILABLE },
]);

// 공개 host에서 API로 바로 가는 요청(실시간 socket 하나)의 기대값. API stub이 떠 있는 동안 보낸다. 호출자가 쓴 주소·cookie·
// Authorization은 API에 닿지 않고, 접속 주소는 ingress가 본 값 하나이며, Origin과 query는 그대로 간다.
export const PUBLIC_API_SMOKE_CASES = Object.freeze([
  {
    mode: 'serving',
    api: 'stub',
    path: '/socket.io/?EIO=4&transport=websocket',
    headers: {
      'X-Forwarded-For': '203.0.113.9',
      'X-Real-IP': '203.0.113.9',
      Forwarded: 'for=203.0.113.9',
      Cookie: 'probe=1',
      Authorization: 'Bearer probe',
      Origin: `https://${CANONICAL_HOST}`,
    },
    expect: { status: 200, api: true },
  },
]);

export function checkPublicApiResponse(testCase, response) {
  if (response.closed) return [`connection closed: ${response.error}`];
  const { headers } = response;
  const problems = [];
  if (response.status !== testCase.expect.status)
    problems.push(`status ${response.status} != ${testCase.expect.status}`);
  if (headers['x-stub-uri'] !== testCase.path || response.body.trim() !== '{"stub":"api"}')
    problems.push('request did not reach the API stub unchanged');
  // 연결 주소는 smoke host에 따라 달라진다. 값이 아니라 '주소 하나이고 호출자가 쓴 값이 아님'을 본다.
  const seen = headers['x-stub-forwarded-for'] ?? '';
  if (!isIP(seen)) problems.push('X-Forwarded-For at API is not one address');
  if (seen === testCase.headers['X-Forwarded-For'])
    problems.push('the address the caller wrote reached API');
  for (const name of [
    'x-stub-real-ip',
    'x-stub-forwarded',
    'x-stub-cookie',
    'x-stub-authorization',
  ])
    if (headers[name]) problems.push(`${name.slice('x-stub-'.length)} reached API`);
  if (headers['x-stub-origin'] !== testCase.headers.Origin)
    problems.push('Origin did not reach API as it came');
  return problems;
}

async function publicApiChecks(ports) {
  const rows = [];
  for (const testCase of PUBLIC_API_SMOKE_CASES) {
    const response = await request({ ...testCase, ports });
    const problems = checkPublicApiResponse(testCase, response);
    rows.push({
      mode: testCase.mode,
      scheme: 'https',
      host: CANONICAL_HOST,
      method: 'GET',
      path: `${testCase.path} (API stub)`,
      status: response.closed ? 'closed' : response.status,
      pass: problems.length === 0,
      problems,
    });
  }
  return rows;
}

const PRIVATE_FROM_LABELS = Object.freeze({
  web: 'web',
  webPeer: 'web-transit peer',
  apiPeer: 'api-transit peer',
});

export function checkPrivateResponse(testCase, response) {
  const { expect } = testCase;
  const problems = [];
  if (response.status !== expect.status)
    problems.push(`status ${response.status} != ${expect.status}`);
  if (expect.json !== undefined) {
    if (response.contentType !== 'application/json')
      problems.push(`content-type ${response.contentType}`);
    if (response.body !== expect.json) problems.push(`body ${response.body} != ${expect.json}`);
  }
  if (expect.api) {
    if (response.stubUri !== testCase.path || response.body !== '{"stub":"api"}')
      problems.push('request did not reach the API stub unchanged');
    const forwardedFor = expect.forwardedFor ?? null;
    if (response.forwardedFor !== forwardedFor)
      problems.push(
        `X-Forwarded-For at API ${JSON.stringify(response.forwardedFor)} != ${JSON.stringify(forwardedFor)}`,
      );
    if (response.realIp !== null) problems.push(`X-Real-IP reached API: ${response.realIp}`);
  } else if (response.stubUri !== null) {
    problems.push('request reached API');
  }
  return problems.length ? [...problems, response.raw] : [];
}

function startApiStub({ names, directories, nginxImage }) {
  docker([
    'run',
    '-d',
    '--label',
    LABEL,
    '--name',
    names.api,
    '--network',
    names.apiNetwork,
    '--network-alias',
    'api',
    '-v',
    `${directories.stub}/api.conf:/etc/nginx/conf.d/default.conf:ro`,
    nginxImage,
  ]);
}

// API 배포 document가 보낼 곳을 바꾸는 방법(infra/user-host/api/ssm/rollout.sh route_api)을 실제 nginx에서 본다: 이름 파일 한 줄은
// reload 때만 읽히고, 확인 listener가 답한 이름의 container로 private listener의 요청이 간다. 확인 listener는 ingress container
// 밖에서 닿지 않는다.
// Web의 fetch처럼 연결 하나를 유지한 채 쉬다가 다시 쓴다. 그사이 reload가 있어도 둘째 요청의 답을 받고, 그 답이 연결을 닫아야 한다.
// 첫 답을 받으면 'ready'를 적고, stdin으로 신호를 받으면 둘째 요청을 보낸다.
const KEPT_CONNECTION_SCRIPT = `
const socket = require('node:net').connect(8081, 'ingress');
const ask = () => socket.write('GET ${PRIVATE_LEGAL_PATH} HTTP/1.1\\r\\nHost: ingress\\r\\n\\r\\n');
let text = '';
let ready = false;
const end = (value) => { console.log(value); process.exit(0); };
socket.on('data', (chunk) => {
  text += chunk;
  if (!text.includes('{"stub":"api"}')) return;
  if (!ready) {
    text = '';
    ready = true;
    console.log('ready');
    process.stdin.once('data', ask);
  } else
    end(text.slice(9, 12) + ' ' + (/^connection: (.*)$/im.exec(text)?.[1].trim() ?? 'none'));
});
socket.on('error', (error) => end(error.code));
socket.on('close', () => end('closed before the answer'));
setTimeout(() => end('timeout'), 30000);
ask();
`;

async function apiRouteChecks({ names, directories }) {
  const file = join(directories.mode, 'api-upstream.conf');
  const confirm = () =>
    docker(
      [
        'exec',
        names.ingress,
        'curl',
        '-s',
        '-m',
        '1',
        'http://127.0.0.1:8082/__ingress/api-upstream',
      ],
      { allowFailure: true },
    ).stdout.trim();
  const reload = async (expected) => {
    docker(['exec', names.ingress, 'nginx', '-t']);
    docker(['exec', names.ingress, 'nginx', '-s', 'reload']);
    for (let attempt = 0; attempt < 10 && confirm() !== `api-upstream=${expected}`; attempt += 1)
      await sleep(1000);
  };
  const point = (name) => {
    writeFileSync(file, `set $api_name ${name};\n`);
    chmodSync(file, 0o644);
  };
  const rows = [];
  const check = (label, actual, expected) =>
    rows.push({
      mode: 'serving',
      scheme: 'loopback',
      method: '—',
      path: `API route: ${label}`,
      status: actual,
      pass: actual === expected,
      problems: actual === expected ? [] : [`${actual} != ${expected}`],
    });
  const answer = () => {
    const response = probePrivate(names.web, 'ingress', PRIVATE_LEGAL_PATH);
    return `${response.status} ${response.body}`;
  };
  const reached = '200 {"stub":"api"}';
  const missing = `${names.api}-missing`;
  check('default name', confirm(), 'api-upstream=api');
  point(missing);
  check('a file alone changes nothing', `${confirm()} ${answer()}`, `api-upstream=api ${reached}`);
  await reload(missing);
  check('the written name after a reload', confirm(), `api-upstream=${missing}`);
  check('requests follow the name', answer(), `503 ${API_UNAVAILABLE.json}`);
  point(names.api);
  await reload(names.api);
  check('a container name', `${confirm()} ${answer()}`, `api-upstream=${names.api} ${reached}`);
  rmSync(file);
  check('removing the file keeps the name', confirm(), `api-upstream=${names.api}`);
  await reload('api');
  check('the default name again', `${confirm()} ${answer()}`, `api-upstream=api ${reached}`);
  const kept = spawn('docker', ['exec', '-i', names.web, 'node', '-e', KEPT_CONNECTION_SCRIPT]);
  let keptAnswer = '';
  const keptClosed = new Promise((done) => kept.on('close', done));
  const firstAnswer = new Promise((done) =>
    kept.stdout.on('data', (chunk) => {
      keptAnswer += chunk;
      done();
    }),
  );
  await Promise.race([firstAnswer, keptClosed]);
  docker(['exec', names.ingress, 'nginx', '-s', 'reload']);
  // nginx keeps the connection for 5 seconds from when it goes idle, also across a reload (keepalive_min_timeout).
  await sleep(2000);
  kept.stdin.on('error', () => undefined);
  kept.stdin.end('ask\n');
  await keptClosed;
  check(
    'a kept connection answers once more after a reload',
    keptAnswer.trim(),
    'ready\n200 close',
  );
  const outside = docker(
    [
      'exec',
      names.web,
      'node',
      '-e',
      'fetch("http://ingress:8082/__ingress/api-upstream", { signal: AbortSignal.timeout(3000) }).then((response) => console.log(response.status), () => console.log("closed"))',
    ],
    { allowFailure: true },
  ).stdout.trim();
  check('the confirm listener from another container', outside, 'closed');
  return rows;
}

// 저장해 둔 답(snippets/reuse-page.conf·reuse-file.conf)을 실제 nginx에서 본다. stub Web이 답마다 붙이는 번호가 같으면 저장된 답이고
// 다르면 Web까지 간 것이다. 자정의 앞뒤는 시계를 옮길 수 없어 ingress-config test가 설정의 map으로 본다.
export const STORED_PAGE_DRAIN_MS = 6_000;
async function storedAnswerChecks({ names, directories, ports }) {
  const rows = [];
  const gzip = { 'Accept-Encoding': 'gzip, deflate, br' };
  const ask = (path, headers = {}, method = 'GET') =>
    request({ path, method, ports, headers: { ...gzip, ...headers } });
  const number = (response) => response.headers?.['x-stub-answer'] ?? `status ${response.status}`;
  const check = (label, pass, detail) =>
    rows.push({
      mode: 'serving',
      scheme: 'https',
      method: '—',
      path: `stored answer: ${label}`,
      status: detail,
      pass,
      problems: pass ? [] : [String(detail)],
    });
  // 두 번 물어 둘째가 저장된 답인지.
  const repeated = async (label, stored, path, headers, method) => {
    const answers = [
      number(await ask(path, headers, method)),
      number(await ask(path, headers, method)),
    ];
    check(label, (answers[0] === answers[1]) === stored, answers.join(' → '));
  };

  for (const path of ['/', '/privacy', '/terms']) await repeated(`${path} is reused`, true, path);
  const landing = await ask('/');
  const promoted = await ask('/?utm_source=probe&utm_medium=b&utm_campaign=c');
  check(
    'a promotion address gets the same landing',
    number(landing) === number(promoted),
    `${number(landing)} → ${number(promoted)}`,
  );
  check(
    'browsers are still told to keep nothing',
    promoted.headers['cache-control'] === 'private, no-store',
    promoted.headers['cache-control'],
  );
  check(
    'the page does not name the trace of the request it was drawn for',
    promoted.headers['server-timing'] === undefined,
    promoted.headers['server-timing'] ?? 'none',
  );
  await sleep(STORED_PAGE_DRAIN_MS);
  const drawn = await ask('/?utm_source=probe');
  check(
    'the landing is drawn again after its time, without the query',
    number(drawn) !== number(landing) && drawn.headers['x-stub-uri'] === '/',
    `${number(landing)} → ${number(drawn)} ${drawn.headers['x-stub-uri']}`,
  );
  const plain = await ask('/', { 'Accept-Encoding': 'identity' });
  check(
    'a browser without gzip gets its own answer',
    number(plain) !== number(drawn) && plain.headers['x-stub-encoding'] === 'none',
    `${number(drawn)} → ${number(plain)} ${plain.headers['x-stub-encoding']}`,
  );
  await repeated('a request with a cookie is not', false, '/', { Cookie: 'probe=1' });
  await repeated('for a visitor who came before too', true, '/', {
    Cookie: '__Host-entry-channel=SEARCH.LANDING.-.2027-01-02.2027-01-02.visited',
  });
  await repeated('a screen change inside the app is not', false, '/?_rsc=probe', { RSC: '1' });
  const inApp = await ask('/?_rsc=probe', { RSC: '1' });
  check(
    'a screen change keeps its query',
    inApp.headers['x-stub-uri'] === '/?_rsc=probe',
    inApp.headers['x-stub-uri'],
  );
  await repeated('a version address is not', false, '/privacy?version=2026-11-01');
  await repeated('the login screen is not', false, '/login');
  await repeated('a request to the BFF is not', false, '/api/users/me');
  await repeated('a request that is not a read is not', false, '/', {}, 'POST');

  // 저장하는 답은 모두가 받으므로 한 방문자의 header가 그 답을 바꿀 수 없어야 한다. 저장하지 않는 요청은 header를 그대로 가진다.
  const file = '/_next/static/chunks/probe.js';
  await sleep(STORED_PAGE_DRAIN_MS);
  // ingress가 Web에 보내는 header의 전부. 요청 번호도 방문자가 적은 글자가 아니라 ingress가 만든 것이다.
  const sentByIngress = [
    'accept-encoding',
    'host',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-request-id',
  ];
  for (const path of ['/', '/privacy', '/terms', file]) {
    const first = await request({
      path,
      ports,
      headers: {
        ...gzip,
        'Content-Length': '13',
        'User-Agent': 'visitor-agent',
        'X-Request-Id': 'visitor-number',
        'X-Stub-Visitor': 'visitor-header',
      },
      body: 'visitor-body!',
    });
    const second = await ask(path);
    const received = decodeURIComponent(first.headers?.['x-stub-received'] ?? '%7B%7D');
    const names = Object.keys(JSON.parse(received)).sort();
    check(
      `${path} is drawn without anything the visitor it is drawn for sent`,
      names.join() === sentByIngress.join() &&
        !received.includes('visitor') &&
        number(first) === number(second),
      `${names.join(' ')} ${number(first)} → ${number(second)}`,
    );
  }
  for (const [label, path, headers, method] of [
    ['a request with a cookie', '/', { Cookie: 'probe=1' }],
    ['a screen change', '/privacy', { RSC: '1' }],
    ['a version address', '/terms?version=2026-11-01', {}],
    ['a request that is not a read', '/', {}, 'POST'],
  ]) {
    const answer = await ask(path, { ...headers, 'X-Stub-Visitor': 'own' }, method);
    check(
      `${label} keeps its headers and its address`,
      answer.headers['x-stub-visitor'] === 'own' && answer.headers['x-stub-uri'] === path,
      `${answer.headers['x-stub-visitor']} ${answer.headers['x-stub-uri']}`,
    );
  }

  // 저장된 답이 없을 때 온 오류와 Set-Cookie는 저장하지 않는다.
  const setStub = (query) =>
    docker([
      'exec',
      names.web,
      'node',
      '-e',
      `fetch('http://127.0.0.1:3000/__stub?${query}').then((answer) => process.exit(answer.ok ? 0 : 1))`,
    ]);
  await sleep(STORED_PAGE_DRAIN_MS);
  setStub('status=500');
  const failed = await ask('/privacy');
  setStub('');
  const recovered = await ask('/privacy');
  check(
    'an error is not',
    failed.status === 500 && recovered.status === 200,
    `${failed.status} → ${recovered.status}`,
  );
  setStub('cookie=1');
  await repeated('an answer that sets a cookie is not', false, '/terms');
  setStub('');

  await repeated('a script is reused', true, file);
  await repeated('a style is reused', true, '/_next/static/chunks/probe.css');
  await repeated('for a member too', true, file, { Cookie: 'probe=1' });
  await repeated('a font is not', false, '/_next/static/media/probe.woff2');
  await repeated('a file whose name stays is not', false, '/_next/static/open-source-licenses.txt');
  setStub('status=404');
  await repeated('a missing file is not', false, '/_next/static/chunks/gone.js');
  setStub('');

  // host의 표시 파일 하나로 저장을 끄고 켠다. 점검 mode는 저장된 답이 있어도 바로 점검 화면이다.
  const flag = async (name, run) => {
    const path = join(directories.mode, name);
    // macOS의 bind mount는 파일을 쓰고 지운 것이 container에 조금 늦게 보인다.
    const seen = async (expected) => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const { status } = docker(
          ['exec', names.ingress, 'test', '-f', `/run/dormduri-mode/${name}`],
          { allowFailure: true },
        );
        if ((status === 0) === expected) return;
        await sleep(250);
      }
      throw new Error(`the ingress did not see the ${name} file change`);
    };
    writeFileSync(path, '');
    chmodSync(path, 0o644);
    await seen(true);
    await run();
    rmSync(path);
    await seen(false);
  };
  await repeated('on before the switch', true, '/');
  await flag('store-off', async () => {
    await repeated('the switch turns the pages off', false, '/');
    await repeated('and the files', false, file);
  });
  await repeated('on again', true, '/');
  await flag('maintenance', async () => {
    const { status } = await ask('/');
    check('maintenance mode does not wait for a stored page', status === 503, status);
  });

  // 배포가 보낼 Web을 바꾸면 앞 Web의 화면을 내지 않는다(이름 파일과 reload, infra/user-host/ssm/rollout.sh).
  const nameFile = join(directories.mode, 'web-upstream.conf');
  const point = async (name) => {
    docker(['exec', names.ingress, 'nginx', '-s', 'reload']);
    const url = 'http://127.0.0.1:8083/__ingress/web-upstream';
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const seen = docker(['exec', names.ingress, 'curl', '-s', '-m', '1', url], {
        allowFailure: true,
      }).stdout.trim();
      if (seen === `web-upstream=${name}`) return;
      await sleep(500);
    }
    throw new Error(`the ingress did not take the Web name ${name}`);
  };
  // 열어 둔 연결은 reload 뒤에도 물러나는 nginx가 앞 Web으로 답하므로 물을 때마다 새로 연결한다.
  const askAnew = async () => {
    const answers = [];
    for (const path of ['/', file])
      answers.push(number(await request({ path, ports, headers: gzip, agent: false })));
    return answers;
  };
  const before = await askAnew();
  writeFileSync(nameFile, `set $web_name ${names.web};\n`);
  chmodSync(nameFile, 0o644);
  await point(names.web);
  const after = await askAnew();
  check('a new Web draws its own landing', before[0] !== after[0], `${before[0]} → ${after[0]}`);
  check('and its files stay', before[1] === after[1], `${before[1]} → ${after[1]}`);
  rmSync(nameFile);
  await point('web');
  return rows;
}

async function privateListenerChecks({ names, directories, nginxImage, ports }) {
  const rows = [];
  const containers = { web: names.web, webPeer: names.webPeer, apiPeer: names.apiPeer };
  const nextApiState = { none: 'stub', stub: 'stopped' };
  let api = 'none';
  for (const testCase of PRIVATE_LISTENER_SMOKE_CASES) {
    const changed = testCase.api !== api;
    if (changed && testCase.api !== nextApiState[api])
      throw new Error(`private listener case order: API ${api} -> ${testCase.api}`);
    if (changed && testCase.api === 'stub') startApiStub({ names, directories, nginxImage });
    // API stub을 내리기 직전: ingress resolver가 stub 주소를 이미 알고 있으므로 공개 경로도 바로 닿는다.
    if (changed && testCase.api === 'stopped') {
      rows.push(...(await publicApiChecks(ports)));
      rows.push(...(await apiRouteChecks({ names, directories })));
      docker(['rm', '-f', names.api], { allowFailure: true });
    }
    api = testCase.api;
    // The other Web transit peer reaches the ingress by its fixed address; the others use the network alias.
    const target = testCase.from === 'webPeer' ? WEB_TRANSIT.ingress : 'ingress';
    const container = containers[testCase.from];
    const response = changed
      ? await probeUntil(
          container,
          target,
          testCase.path,
          (candidate) => checkPrivateResponse(testCase, candidate).length === 0,
          testCase.headers,
        )
      : probePrivate(container, target, testCase.path, testCase.headers);
    const suffix = testCase.from === 'web' ? ` (API ${testCase.api})` : '';
    rows.push(
      privateRow(
        `${PRIVATE_FROM_LABELS[testCase.from]}→:8081${testCase.path}${suffix}`,
        response,
        checkPrivateResponse(testCase, response),
      ),
    );
  }
  return rows;
}

// 접속 log 행(OO-R1): client 주소는 IPv4 /24·IPv6 /48로 가린 값, 요청 경로에 query string 없음, referer 없음.
// queryRow: query가 붙은 요청(stub 전용 `/_next/image` case)도 행이 남는지 본다. 실제 Web image에서는 그 case를 보내지 않으므로
// 끈다(log 형식은 Web과 무관하게 stub smoke가 본다).
export function checkAccessLog(text, { queryRow = true } = {}) {
  const rows = text
    .split('\n')
    .map((line) => /^(\S+) - \[[^\]]+\] "(\S+) (\S+) (\S+)" (\d{3}) /u.exec(line))
    .filter(Boolean);
  const problems = [];
  if (rows.length < 20) problems.push(`only ${rows.length} access rows`);
  for (const [line, client, , path] of rows) {
    if (!/^(?:\d{1,3}\.\d{1,3}\.\d{1,3}\.0\/24|[0-9a-f:]*::\/48|-)$/u.test(client))
      problems.push(`client is not masked: ${line}`);
    if (path.includes('?')) problems.push(`query string kept: ${line}`);
  }
  if (text.includes('referer.invalid')) problems.push('referer kept in the access log');
  if (queryRow && !rows.some(([, , , path]) => path === '/_next/image'))
    problems.push('the request with a query string has no row');
  for (const address of [WEB_TRANSIT.web, '203.0.113.9'])
    if (text.includes(address)) problems.push(`full address ${address} in the log`);
  return { rows: rows.length, problems };
}

// error log(stderr, OO-R1): nginx는 error 줄에 원본 client 주소·query가 붙은 요청 줄·referrer를 붙이므로 alert 미만 줄과 요청
// 문맥(`client:`·`request:`·`referrer:`)이 없어야 한다. 문제 줄의 IPv4 숫자는 가려 적는다.
export function checkErrorLog(text) {
  const lines = text.split('\n').filter(Boolean);
  const problems = [];
  const masked = (line) => line.replace(/\d{1,3}(?:\.\d{1,3}){3}/gu, '<IPv4>');
  for (const line of lines) {
    if (/\[(?:debug|info|notice|warn|error|crit)\]/u.test(line))
      problems.push(`error log line below alert: ${masked(line)}`);
    if (/(?:^|[ ,])(?:client|request|referrer): /u.test(line))
      problems.push(`request context in the error log: ${masked(line)}`);
  }
  if (text.includes('referer.invalid')) problems.push('referer in the error log');
  return { lines: lines.length, problems };
}

// 운영 compose의 Web environment(registry digest 자리는 같은 형식의 placeholder).
export function userHostWebEnvironment(repoRoot = defaultRepoRoot) {
  const result = spawnSync(
    'docker',
    buildComposeArgs(loadComposeInventory(repoRoot), 'user-host', ['config', '--format', 'json'], {
      repoRoot,
    }),
    { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...USER_HOST_RENDER_ENVIRONMENT } },
  );
  if (result.status !== 0) throw new Error(`user-host compose render failed: ${result.stderr}`);
  return JSON.parse(result.stdout).services.web.environment;
}

export async function runIngressSmoke({
  repoRoot = defaultRepoRoot,
  webImage,
  ingressImage,
  keepImage = false,
} = {}) {
  const inventory = loadImageInventory(repoRoot);
  const nginxImage = resolveImageReference(
    repoRoot,
    inventory.images.find((image) => image.name === 'user-host-ingress'),
  );
  // stub Web·probe peer의 node image(Web build image와 같은 pin).
  const nodeImage = resolveImageReference(
    repoRoot,
    inventory.images.find((image) => image.name === 'web-build-node'),
  );
  const suffix = `${process.pid}-${Date.now()}`;
  const names = {
    image: `dormduri-ingress:smoke-${suffix}`,
    network: `dormduri-ingress-smoke-${suffix}`,
    apiNetwork: `dormduri-ingress-smoke-api-${suffix}`,
    web: `dormduri-ingress-smoke-web-${suffix}`,
    ingress: `dormduri-ingress-smoke-ingress-${suffix}`,
    webPeer: `dormduri-ingress-smoke-web-peer-${suffix}`,
    apiPeer: `dormduri-ingress-smoke-api-peer-${suffix}`,
    api: `dormduri-ingress-smoke-api-${suffix}`,
  };
  // 주어진 ingress image(Web CD가 push 전에 build한 것)는 build하지 않고 그대로 쓰며 끝나도 지우지 않는다.
  if (ingressImage) names.image = ingressImage;
  const directories = prepareHostDirectories(repoRoot);
  const rows = [];
  try {
    if (!ingressImage)
      docker([
        'build',
        '--quiet',
        '--label',
        LABEL,
        '-t',
        names.image,
        resolve(repoRoot, 'infra/user-host/ingress'),
      ]);
    const mounts = [
      '-v',
      `${directories.tls}:/etc/dormduri-tls:ro`,
      '-v',
      `${directories.acme}:/var/www/acme:ro`,
      '-v',
      `${directories.mode}:/run/dormduri-mode:ro`,
    ];
    const hardening = [
      '--read-only',
      '--tmpfs',
      '/tmp:size=16m,mode=1777',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
    ];
    docker(['run', '--rm', ...hardening, ...mounts, names.image, 'nginx', '-t']);
    // Web은 바깥으로 나가는 경로가 없는 network에만 둔다. 실제 Web image(운영 Sentry 설정)가 이 smoke에서 만든 오류·trace를
    // 바깥으로 보내지 못한다.
    docker([
      'network',
      'create',
      '--internal',
      '--label',
      LABEL,
      '--subnet',
      WEB_TRANSIT.subnet,
      '--ip-range',
      WEB_TRANSIT.ipRange,
      '--gateway',
      WEB_TRANSIT.gateway,
      names.network,
    ]);
    docker(['network', 'create', '--label', LABEL, names.apiNetwork]);
    const webArgs = webImage
      ? [
          ...Object.entries(userHostWebEnvironment(repoRoot)).flatMap(([key, value]) => [
            '-e',
            `${key}=${value}`,
          ]),
          webImage,
        ]
      : [
          '-v',
          `${directories.stub}/web.mjs:/stub/web.mjs:ro`,
          '-v',
          `${directories.stub}/web-routes.mjs:/stub/web-routes.mjs:ro`,
          '--entrypoint',
          'node',
          nodeImage,
          '/stub/web.mjs',
        ];
    docker([
      'run',
      '-d',
      '--label',
      LABEL,
      '--name',
      names.web,
      '--network',
      names.network,
      '--ip',
      WEB_TRANSIT.web,
      '--network-alias',
      'web',
      ...webArgs,
    ]);
    // host port는 바깥 경로가 없는 network에서 열리지 않으므로 API network에서 연다. private listener가 Web transit 주소에
    // bind하므로 두 network를 다 붙인 뒤 시작한다.
    docker([
      'create',
      '--label',
      LABEL,
      '--name',
      names.ingress,
      '--network',
      names.apiNetwork,
      '--network-alias',
      'ingress',
      ...hardening,
      ...mounts,
      '-p',
      '127.0.0.1::8080',
      '-p',
      '127.0.0.1::8443',
      names.image,
    ]);
    docker([
      'network',
      'connect',
      '--ip',
      WEB_TRANSIT.ingress,
      '--alias',
      'ingress',
      names.network,
      names.ingress,
    ]);
    docker(['start', names.ingress]);
    const routes = docker(['exec', names.web, 'cat', '/proc/net/route']).stdout;
    if (hasDefaultRoute(routes)) throw new Error('the smoke Web has a route to the outside');
    for (const [name, network] of [
      [names.webPeer, names.network],
      [names.apiPeer, names.apiNetwork],
    ]) {
      docker([
        'run',
        '-d',
        '--label',
        LABEL,
        '--name',
        name,
        '--network',
        network,
        '--entrypoint',
        'sleep',
        nodeImage,
        '600',
      ]);
    }
    const ports = {
      http: publishedPort(names.ingress, 8080),
      https: publishedPort(names.ingress, 8443),
    };
    await waitForIngress(ports);
    if (webImage) await waitForWeb(ports);

    let burstSent = false;
    for (const mode of ['serving', 'rate-limit', 'web-down', 'maintenance']) {
      const cases = INGRESS_SMOKE_CASES.filter(
        (item) => item.mode === mode && !(item.stubOnly && webImage),
      );
      if (!cases.length) continue;
      // 앞 mode의 렌더 경로 요청이 채운 칸이 빈 뒤에 burst를 보내고, burst가 채운 칸이 빈 뒤에 다음 mode로 간다.
      if (mode === 'rate-limit' || burstSent) await sleep(RENDER_LIMIT_DRAIN_MS);
      burstSent = mode === 'rate-limit';
      if (mode === 'web-down') {
        docker(['stop', '--timeout', '5', names.web]);
        // 저장된 화면은 Web이 멈춘 뒤에도 제 시간까지 나간다. 그 시간이 지난 뒤의 답을 본다.
        await sleep(STORED_PAGE_DRAIN_MS);
      }
      if (mode === 'maintenance') {
        writeFileSync(join(directories.mode, 'maintenance'), '');
        chmodSync(join(directories.mode, 'maintenance'), 0o644);
      }
      if (mode === 'serving' && !webImage)
        rows.push(
          ...(await privateListenerChecks({ names, directories, nginxImage, ports })),
          ...(await storedAnswerChecks({ names, directories, ports })),
        );
      for (const testCase of cases) {
        const burst = testCase.burst ? await burstUntilLimited(testCase, ports) : null;
        const response = burst ? burst.response : await request({ ...testCase, ports });
        const problems = [
          ...checkResponse(testCase, response),
          ...(burst ? checkBurst(burst, burst.limited ? readRenderLimit(repoRoot) : null) : []),
        ];
        rows.push({
          mode,
          scheme: testCase.scheme ?? 'https',
          host: testCase.host ?? CANONICAL_HOST,
          method: testCase.method ?? 'GET',
          path: testCase.path,
          status: response.closed ? 'closed' : response.status,
          title: response.title ?? null,
          retryAfter: response.headers?.['retry-after'] ?? null,
          xRobotsTag: response.headers?.['x-robots-tag'] ?? null,
          cacheControl: response.headers?.['cache-control'] ?? null,
          location: response.headers?.location ?? null,
          ...(testCase.expect.sameAs ? { sameAs: testCase.expect.sameAs } : {}),
          ...(burst ? { burst: { accepted: burst.accepted, elapsedMs: burst.elapsedMs } } : {}),
          pass: problems.length === 0,
          problems,
        });
      }
      for (const row of rows.filter((item) => item.mode === mode && item.sameAs)) {
        const reference = rows.find((item) => item.mode === mode && item.path === row.sameAs);
        if (reference && reference.title !== row.title) {
          row.pass = false;
          row.problems.push(`title ${row.title} != ${row.sameAs} title ${reference.title}`);
        }
      }
    }
    const ingressLog = docker(['logs', names.ingress]);
    const log = checkAccessLog(ingressLog.stdout, { queryRow: !webImage });
    rows.push({
      mode: 'all',
      scheme: 'log',
      method: '—',
      path: 'access log rows',
      status: log.rows,
      pass: log.problems.length === 0,
      problems: log.problems,
    });
    const errorLog = checkErrorLog(ingressLog.stderr);
    rows.push({
      mode: 'all',
      scheme: 'log',
      method: '—',
      path: 'error log lines',
      status: errorLog.lines,
      pass: errorLog.problems.length === 0,
      problems: errorLog.problems,
    });
  } finally {
    docker(['rm', '-f', names.ingress, names.web, names.webPeer, names.apiPeer, names.api], {
      allowFailure: true,
    });
    docker(['network', 'rm', names.network, names.apiNetwork], { allowFailure: true });
    if (!keepImage && !ingressImage)
      docker(['image', 'rm', '-f', names.image], { allowFailure: true });
    rmSync(directories.root, { recursive: true, force: true });
  }
  return { webUpstream: webImage ? 'web-image' : 'stub', nginxBase: nginxImage, rows };
}

async function waitForWeb(ports) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const response = await request({ path: '/', ports });
    if (!response.closed && response.status === 200) return;
    await new Promise((done) => setTimeout(done, 1000));
  }
  throw new Error('Web did not answer / through the ingress within 120 seconds');
}

export function renderMarkdownTable(result) {
  const cell = (value) =>
    value === null || value === undefined ? '—' : String(value).replaceAll('|', '\\|');
  const lines = [
    `Web upstream: ${result.webUpstream}. nginx base: ${result.nginxBase}.`,
    '',
    '| mode | scheme | host | method | path | status | <title> | Retry-After | X-Robots-Tag | Cache-Control | Location | 판정 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const row of result.rows) {
    lines.push(
      `| ${[row.mode, row.scheme, row.host ?? '—', row.method, row.burst ? `${row.path} (burst: ${row.burst.accepted} accepted, ${row.burst.elapsedMs} ms)` : row.path, row.status, row.title, row.retryAfter, row.xRobotsTag, row.cacheControl, row.location].map(cell).join(' | ')} | ${row.pass ? 'PASS' : `FAIL ${cell((row.problems ?? []).join('; '))}`} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

function isDirectExecution() {
  return process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isDirectExecution()) {
  const option = (name) =>
    process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
  const result = await runIngressSmoke({
    webImage: option('web-image'),
    ingressImage: option('ingress-image'),
  });
  const outputPath = option('output')
    ? resolve(defaultRepoRoot, option('output'))
    : resolveArtifactPath(defaultRepoRoot, ['infra', 'user-host-ingress-smoke.json']);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(outputPath.replace(/\.json$/u, '.md'), renderMarkdownTable(result));
  const failed = result.rows.filter((row) => !row.pass);
  console.log(
    `Web stage ingress smoke: ${result.rows.length - failed.length}/${result.rows.length} passed. Evidence: ${outputPath}`,
  );
  if (failed.length) {
    for (const row of failed)
      console.error(
        `${row.mode} ${row.method} ${row.host ?? ''}${row.path}: ${(row.problems ?? []).join('; ')}`,
      );
    process.exit(1);
  }
}
