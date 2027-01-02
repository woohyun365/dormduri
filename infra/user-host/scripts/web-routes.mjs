// Web 단계 ingress가 Web route(apps/web/src/app)와 맞는지 보는 데 쓰는 route 목록.
// - opened: Web으로 보내는 page(infra/user-host/README.md 'User host 묶음'의 경로 표). Landing·법적 문서, Auth 화면(가입·
//   로그인·이메일 찾기·재설정·재동의·계정), 정지 안내, 설정·내 정보·알림함·공지·신고 기록·차단 관리·고객센터. 연 조각 아래 page는 모두 OPENED_PAGES나 OPENED_DYNAMIC_PAGES에 있어야
//   한다. 동적 조각이 있는 page는 그 조각 앞까지의 접두로 연다. 목록에 없는 경로는 nginx가 '찾을 수 없음'으로 답한다.
// - openedBff: Web으로 보내는 BFF 경로. 연 화면이 브라우저에서 부르는 BFF(D-AST12)이고, 정확 경로로 연다(nginx가 목록 밖에
//   JSON '준비 중'으로 답한다). Auth·알림·공지·신고·조치·차단·고객센터·실시간 BFF는 OPENED_BFF_ROOTS 아래 route 파일에서 닫는 목록을 빼고 유도한다. 동적 조각이
//   있는 route는 그 조각 앞까지의 접두로 연다. 법적 문서 BFF 셋, 회원 정보 BFF 둘, 알림·공지·신고·조치·차단 목록과 시즌별 기록 수, 로그인하지 않은
//   방문자의 경로 신호는 목록으로 둔다.
// - rendered: Web이 그리는 경로. ingress가 방문자별 요청 한도를 건다(BFF는 API 응답이 JSON으로 가므로 한도 밖).
// - comingSoon: 뒤 단계에서 열 page의 첫 경로 조각. ingress는 이 조각 아래 전부를 '준비 중' 503 화면으로 끝낸다.
// - jsonComingSoon: BFF(`api`) 조각. 열린 BFF 경로 밖은 브라우저 fetch가 읽으므로 같은 503을 화면 대신 JSON으로 끝낸다
//   (공개 API 주소 없음).
// - metadata: Next.js metadata 파일 규칙으로 app 루트에서 만들어지는 경로. 모르는 metadata 파일은 오류로 알려 허용
//   목록을 다시 정하게 한다.
// - Web Proxy의 로그인 redirect(readWebProxyRedirect): ingress가 Web으로 보낸 page라도 Web Proxy(apps/web/src/proxy.ts)가 로그인
//   없는 요청을 로그인 화면으로 보내는 경로는 Web 200이 아니라 307이다. smoke 기대값과 stub Web이 이 규칙을 source에서 읽는다.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const WEB_APP_DIRECTORY = 'apps/web/src/app';
// Next.js가 URL 루트로 내보내는 정적 파일. 여기에 파일이 생기면 ingress 허용 목록에도 들어가야 한다(아니면 404).
export const WEB_PUBLIC_DIRECTORY = 'apps/web/public';
export const OPENED_PAGES = Object.freeze([
  '/',
  '/privacy',
  '/privacy/versions',
  '/terms',
  '/terms/versions',
  '/account',
  '/account/blocks',
  '/account/delete',
  '/account/devices',
  '/account/password',
  '/account/records',
  '/account/records/measures',
  '/account/records/reports',
  '/find-email',
  '/login',
  '/me',
  '/me/nickname',
  '/me/profile',
  '/me/profile/birth-year',
  '/me/profile/campus',
  '/me/profile/college',
  '/me/profile/gender',
  '/notices',
  '/notifications',
  '/password-reset',
  '/reconsent',
  '/restricted',
  '/restricted/withdrawal',
  '/settings',
  '/settings/about',
  '/settings/recovery-email',
  '/signup',
  '/support',
  '/support/faq',
  '/support/inquiries',
  '/support/inquiries/new',
]);
export const OPENED_DYNAMIC_PAGES = Object.freeze([
  '/account/records/measures/[id]',
  '/account/records/reports/[id]',
  '/notices/[noticeId]',
  '/support/faq/[id]',
  '/support/inquiries/[id]',
]);
export const BFF_SEGMENT = 'api';
// BFF를 유도하는 접두. 그 아래 route 파일은 CLOSED_BFF_PATHS가 아니면 연다.
export const OPENED_BFF_ROOTS = Object.freeze([
  '/api/auth/',
  '/api/blocks/',
  '/api/enforcements/',
  '/api/notices/',
  '/api/notifications/',
  '/api/realtime/',
  '/api/reports/',
  '/api/support/',
]);
// 닫는 Auth BFF: 개발용 로그인 목록(dev-users, API에 그 endpoint가 없다)과 session 갱신(renew-session, 브라우저는 session
// 확인 `/api/auth/session/resolve`로 갱신하고 이 route를 부르지 않는다).
export const CLOSED_BFF_PATHS = Object.freeze(['/api/auth/dev-users', '/api/auth/renew-session']);
export const OPENED_BFF_PATHS = Object.freeze([
  '/api/blocks',
  '/api/enforcements',
  '/api/entry',
  '/api/legal/consents',
  '/api/legal/consents/pending',
  '/api/legal/documents/active-bundle',
  '/api/notices',
  '/api/notifications',
  '/api/records/summary',
  '/api/records/years',
  '/api/reports',
  '/api/users/me',
  '/api/users/me/nickname/check',
  '/api/users/me/profile-basics',
]);
const ROUTE_FILE = /^(?:page|route)\.(?:tsx?|jsx?|mdx?)$/u;
// app 루트의 metadata 파일 → 내보내는 경로. Next.js file convention(robots·sitemap·icon) 가운데 지금 쓰는 것만 둔다.
const METADATA_FILES = [
  { pattern: /^robots\.(?:ts|js|txt)$/u, path: () => '/robots.txt' },
  { pattern: /^sitemap\.(?:ts|js|xml)$/u, path: () => '/sitemap.xml' },
  { pattern: /^icon\.(png|ico|jpg|jpeg|svg)$/u, path: (match) => `/icon.${match[1]}` },
];
const METADATA_CONVENTION =
  /^(?:robots|sitemap|manifest|favicon|icon\d*|apple-icon\d*|opengraph-image\d*|twitter-image\d*)\./u;

function hasRouteFile(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      if (hasRouteFile(path)) return true;
    } else if (ROUTE_FILE.test(entry)) {
      return true;
    }
  }
  return false;
}

// app 디렉터리 아래 page·route 파일의 URL 경로. 동적 조각은 `[이름]` 그대로 둔다.
function readRouteFiles(directory, prefix, found) {
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      if (entry.startsWith('_')) continue;
      if (/^[(@]/u.test(entry))
        throw new Error(`unsupported app directory convention: ${prefix}/${entry}`);
      readRouteFiles(path, `${prefix}/${entry}`, found);
    } else if (ROUTE_FILE.test(entry)) {
      found[entry.startsWith('page.') ? 'pages' : 'handlers'].push(prefix || '/');
    }
  }
  return found;
}

export function readWebRoutes(repoRoot) {
  const appDirectory = resolve(repoRoot, WEB_APP_DIRECTORY);
  const segments = [];
  const metadata = [];
  const unknownMetadata = [];
  for (const entry of readdirSync(appDirectory).sort()) {
    const path = join(appDirectory, entry);
    if (statSync(path).isDirectory()) {
      // Private folder `_x`(예: `__tests__`)는 routing에서 빠진다. Route group `(x)`·parallel route `@x`는 그 아래 page의
      // URL이 달라지는데 지금 저장소에는 없으므로, 만나면 이 목록 계산을 다시 정하게 한다.
      if (entry.startsWith('_')) continue;
      if (/^[(@]/u.test(entry)) throw new Error(`unsupported app directory convention: ${entry}`);
      if (hasRouteFile(path)) segments.push(entry);
      continue;
    }
    const known = METADATA_FILES.find(({ pattern }) => pattern.test(entry));
    if (known) metadata.push(known.path(known.pattern.exec(entry)));
    else if (METADATA_CONVENTION.test(entry)) unknownMetadata.push(entry);
  }
  const files = readRouteFiles(appDirectory, '', { pages: [], handlers: [] });
  return {
    segments,
    pages: files.pages.sort(),
    handlers: files.handlers.sort(),
    metadata: metadata.sort(),
    unknownMetadata,
    publicFiles: readPublicFiles(resolve(repoRoot, WEB_PUBLIC_DIRECTORY)),
  };
}

// `.gitkeep` 같은 dotfile은 내보내지 않는 자리 표시라 뺀다.
function readPublicFiles(directory, prefix = '') {
  const files = [];
  for (const entry of readdirSync(directory).sort()) {
    if (entry.startsWith('.')) continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) files.push(...readPublicFiles(path, `${prefix}/${entry}`));
    else files.push(`${prefix}/${entry}`);
  }
  return files;
}

// 동적 조각(`[이름]`) 앞까지의 접두(`/`로 끝남).
const dynamicPrefix = (path) => path.slice(0, path.indexOf('/[') + 1);

// 여는 page 가운데 동적 조각이 있는 것의 접두. 그 접두에도 렌더 경로 요청 한도를 건다.
export function openedPagePrefixes() {
  return OPENED_DYNAMIC_PAGES.map(dynamicPrefix);
}

// 여는 BFF: 동적 조각이 있는 route는 그 조각 앞까지의 접두로, 나머지는 정확 경로로 연다. 접두 아래 정적 route는 접두가 덮는다.
export function openedBffRoutes(routes) {
  const handlers = routes.handlers.filter(
    (handler) =>
      OPENED_BFF_ROOTS.some((root) => handler.startsWith(root)) &&
      !CLOSED_BFF_PATHS.includes(handler),
  );
  const prefix = [
    ...new Set(handlers.filter((handler) => handler.includes('/[')).map(dynamicPrefix)),
  ].sort();
  const exact = [
    ...handlers.filter(
      (handler) => !handler.includes('[') && !prefix.some((path) => handler.startsWith(path)),
    ),
    ...OPENED_BFF_PATHS,
  ].sort();
  return { exact, prefix };
}

export const WEB_PROXY_FILE = 'apps/web/src/proxy.ts';
// redirect를 만드는 줄의 꼴. proxy.ts의 로그인 redirect가 이 꼴(보호 경로 접두와 auth cookie 없음 → 로그인 경로에 `next`=
// returnTarget이 고른 돌아올 주소)이 아니게 바뀌면 여기서 멈춰 smoke 기대값(ingress-smoke.mjs)과 stub Web을 다시 정하게 한다. 꼴은
// `pathname` 정의부터 redirect까지이고, 그 사이에 `return`(보호 경로를 먼저 내보냄)이나 `pathname` 재대입이 생겨도 멈춘다.
// 그 앞 code(legal 경로 판정)는 읽지 않으므로 Web CD가 push 전에 실제 image로 도는 smoke가 받는다.
const BETWEEN_WITHOUT_EXIT = String.raw`(?:(?!\breturn\b|\bpathname\s*=(?!=))[\s\S])*?`;
const PROXY_REDIRECT_SHAPE = new RegExp(
  [
    String.raw`const pathname = request\.nextUrl\.pathname;`,
    BETWEEN_WITHOUT_EXIT,
    String.raw`const isProtectedRoute = PROTECTED_PREFIXES\.some\(\(prefix\) => pathname\.startsWith\(prefix\)\);`,
    BETWEEN_WITHOUT_EXIT,
    String.raw`if \(isProtectedRoute && !hasAuthTransport\) \{`,
    String.raw`\s*const loginUrl = new URL\('(?<login>\/[^']*)', request\.url\);`,
    String.raw`\s*loginUrl\.searchParams\.set\('(?<next>[^']+)', returnTarget\(pathname, request\.nextUrl\.searchParams\)\);`,
    String.raw`\s*return NextResponse\.redirect\(loginUrl\);\s*\}`,
  ].join(''),
  'u',
);
// 돌아올 주소를 고르는 함수(returnTarget)의 글자 그대로. 요청 pathname만 담고, RETURN_QUERY_PATH 한 주소만 이름마다 값이 하나이고
// RETURN_QUERY_VALUE 꼴인 query를 이름 순서대로 더 담는다. 함수가 달라지면 여기서 멈춰 아래 webProxyRedirect를 함께 고치게 한다.
const RETURN_TARGET_SOURCE = `function returnTarget(pathname: string, query: URLSearchParams): string {
  if (pathname !== RETURN_QUERY_PATH) return pathname;
  const kept = RETURN_QUERY_NAMES.flatMap((name) => {
    const values = query.getAll(name);
    return values.length === 1 && RETURN_QUERY_VALUE.test(values[0] ?? '')
      ? [\`\${name}=\${values[0]}\`]
      : [];
  });
  return kept.length > 0 ? \`\${pathname}?\${kept.join('&')}\` : pathname;
}`;

function stringArray(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) throw new Error(`${WEB_PROXY_FILE}: ${label} is not in the form this reader knows`);
  // 주석(`//` 줄)의 따옴표는 값이 아니다.
  const values = [...match[1].replace(/\/\/.*$/gmu, '').matchAll(/'([^']*)'/gu)].map(
    (value) => value[1],
  );
  if (!values.length) throw new Error(`${WEB_PROXY_FILE}: ${label} is empty`);
  return values;
}

// 돌아올 주소에 query를 남기는 규칙(RETURN_QUERY_PATH·RETURN_QUERY_NAMES·RETURN_QUERY_VALUE).
function returnQuery(source) {
  const path = /^const RETURN_QUERY_PATH = '(\/[^']*)';$/mu.exec(source);
  const value = /^const RETURN_QUERY_VALUE = \/(\^\S+\$)\/;$/mu.exec(source);
  if (!path || !value || !source.includes(RETURN_TARGET_SOURCE))
    throw new Error(`${WEB_PROXY_FILE}: the return address is not in the form this reader knows`);
  return Object.freeze({
    path: path[1],
    names: Object.freeze(
      stringArray(
        source,
        /^const RETURN_QUERY_NAMES = \[([^\]]*)\] as const;$/mu,
        'RETURN_QUERY_NAMES',
      ),
    ),
    value: value[1],
  });
}

// Web Proxy의 로그인 redirect 규칙: 보호 경로 접두(PROTECTED_PREFIXES), Proxy가 도는 경로(config.matcher), 로그인 경로와
// 돌아올 화면을 담는 query 이름, 그 주소에 남는 query. smoke는 로그인 cookie 없이 요청하므로 보호 경로는 늘 redirect다.
export function readWebProxyRedirect(repoRoot) {
  return parseWebProxyRedirect(readFileSync(resolve(repoRoot, WEB_PROXY_FILE), 'utf8'));
}

export function parseWebProxyRedirect(source) {
  const shape = PROXY_REDIRECT_SHAPE.exec(source);
  if (!shape)
    throw new Error(`${WEB_PROXY_FILE}: the login redirect is not in the form this reader knows`);
  return Object.freeze({
    protectedPrefixes: Object.freeze(
      stringArray(
        source,
        /^const PROTECTED_PREFIXES = \[([^\]]*)\] as const;$/mu,
        'PROTECTED_PREFIXES',
      ),
    ),
    matcher: Object.freeze(
      stringArray(source, /^ {2}matcher: \[([\s\S]*?)^ {2}\],$/mu, 'config.matcher'),
    ),
    loginPath: shape.groups.login,
    nextParameter: shape.groups.next,
    returnQuery: returnQuery(source),
  });
}

// Next.js matcher 가운데 proxy.ts가 쓰는 두 꼴(정확 경로, `/<조각>/:path*`)만 안다. 다른 꼴이 생기면 멈춘다.
function matcherCovers(pattern, pathname) {
  const wildcard = /^(\/[^:*()?]+)\/:path\*$/u.exec(pattern);
  if (wildcard) return pathname === wildcard[1] || pathname.startsWith(`${wildcard[1]}/`);
  if (/[:*()?]/u.test(pattern)) throw new Error(`unknown proxy matcher form: ${pattern}`);
  return pathname === pattern;
}

// proxy.ts returnTarget과 같은 규칙(RETURN_TARGET_SOURCE).
function returnTarget(rule, pathname, searchParams) {
  if (pathname !== rule.path) return pathname;
  const value = new RegExp(rule.value, 'u');
  const kept = rule.names.flatMap((name) => {
    const values = searchParams.getAll(name);
    return values.length === 1 && value.test(values[0]) ? [`${name}=${values[0]}`] : [];
  });
  return kept.length > 0 ? `${pathname}?${kept.join('&')}` : pathname;
}

// 로그인 cookie 없는 요청 경로(pathname, query 포함 가능)에 Web Proxy가 내는 Location. redirect하지 않으면 null이다. Next.js는 같은
// origin의 redirect URL을 상대 경로로 내므로 pathname과 query만 돌려준다(origin은 무엇이든 같다).
export function webProxyRedirect(rules, path) {
  const { pathname, searchParams } = new URL(path, 'http://web.invalid');
  if (!rules.matcher.some((pattern) => matcherCovers(pattern, pathname))) return null;
  if (!rules.protectedPrefixes.some((prefix) => pathname.startsWith(prefix))) return null;
  const login = new URL(rules.loginPath, 'http://web.invalid');
  login.searchParams.set(
    rules.nextParameter,
    returnTarget(rules.returnQuery, pathname, searchParams),
  );
  return `${login.pathname}${login.search}`;
}

export function expectedIngressRoutes(routes) {
  const opened = new Set(OPENED_PAGES.map((page) => page.split('/')[1]).filter(Boolean));
  const bff = openedBffRoutes(routes);
  return {
    bff,
    exact: [
      ...OPENED_PAGES,
      ...bff.exact,
      '/_next/image',
      ...routes.metadata,
      ...routes.publicFiles,
    ].sort(),
    prefix: ['/_next/static/', ...openedPagePrefixes(), ...bff.prefix].sort(),
    rendered: [...OPENED_PAGES, ...openedPagePrefixes(), '/_next/image'].sort(),
    comingSoon: routes.segments
      .filter((segment) => !opened.has(segment) && segment !== BFF_SEGMENT)
      .sort(),
    jsonComingSoon: routes.segments.filter((segment) => segment === BFF_SEGMENT),
  };
}
