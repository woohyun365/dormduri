// Web 단계 ingress가 Web route(apps/web/src/app)와 맞는지 보는 데 쓰는 route 목록.
// - opened: Web으로 보내는 page(infra/user-host/README.md 'User host 묶음'의 경로 표). Landing·법적 문서와 Auth 화면.
//   Auth 화면은 가입·로그인·재설정·재동의와 로그인 뒤 계정 화면이고, 그 조각 아래 page는 모두 이 목록에 있어야 한다.
//   목록에 없는 경로는 nginx가 '찾을 수 없음'으로 답한다.
// - openedBff: Web으로 보내는 BFF 경로. Auth 화면이 브라우저에서 부르는 BFF(D-AST12)이고, 정확 경로로 연다(nginx가
//   목록 밖에 JSON '준비 중'으로 답한다). Auth BFF는 `/api/auth/` 아래 route 파일에서 닫는 목록을 빼고 유도한다. 동적 조각이 있는
//   route는 그 조각 앞까지의 접두로 연다. 재동의·가입 동의 단계가 부르는 법적 문서 BFF 셋은 목록으로 둔다.
// - rendered: Web이 그리는 경로. ingress가 방문자별 요청 한도를 건다(BFF는 API 응답이 JSON으로 가므로 한도 밖).
// - comingSoon: 뒤 단계에서 열 page의 첫 경로 조각. ingress는 이 조각 아래 전부를 '준비 중' 503 화면으로 끝낸다.
// - jsonComingSoon: BFF(`api`) 조각. 열린 BFF 경로 밖은 브라우저 fetch가 읽으므로 같은 503을 화면 대신 JSON으로 끝낸다
//   (공개 API 주소 없음).
// - metadata: Next.js metadata 파일 규칙으로 app 루트에서 만들어지는 경로. 모르는 metadata 파일은 오류로 알려 허용
//   목록을 다시 정하게 한다.
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const WEB_APP_DIRECTORY = 'apps/web/src/app';
// Next.js가 URL 루트로 내보내는 정적 파일. 여기에 파일이 생기면 ingress 허용 목록에도 들어가야 한다(아니면 404).
export const WEB_PUBLIC_DIRECTORY = 'apps/web/public';
export const OPENED_PAGES = Object.freeze([
  '/',
  '/privacy',
  '/terms',
  '/account',
  '/account/delete',
  '/account/devices',
  '/account/password',
  '/login',
  '/password-reset',
  '/reconsent',
  '/signup',
]);
export const BFF_SEGMENT = 'api';
// Auth BFF를 유도하는 접두. 그 아래 route 파일은 CLOSED_BFF_PATHS가 아니면 연다.
export const OPENED_BFF_ROOTS = Object.freeze(['/api/auth/']);
// 닫는 Auth BFF: 개발용 로그인 목록(dev-users, API에 그 endpoint가 없다)과 session 갱신(renew-session, 브라우저는 session
// 확인 `/api/auth/session/resolve`로 갱신하고 이 route를 부르지 않는다).
export const CLOSED_BFF_PATHS = Object.freeze(['/api/auth/dev-users', '/api/auth/renew-session']);
export const OPENED_BFF_PATHS = Object.freeze([
  '/api/legal/consents',
  '/api/legal/consents/pending',
  '/api/legal/documents/active-bundle',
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

// 여는 BFF: 동적 조각(`[이름]`)이 있는 route는 그 조각 앞까지의 접두(`/`로 끝남)로, 나머지는 정확 경로로 연다. 접두 아래
// 정적 route는 접두가 덮는다.
export function openedBffRoutes(routes) {
  const handlers = routes.handlers.filter(
    (handler) =>
      OPENED_BFF_ROOTS.some((root) => handler.startsWith(root)) &&
      !CLOSED_BFF_PATHS.includes(handler),
  );
  const prefix = [
    ...new Set(
      handlers
        .filter((handler) => handler.includes('/['))
        .map((handler) => handler.slice(0, handler.indexOf('/[') + 1)),
    ),
  ].sort();
  const exact = [
    ...handlers.filter(
      (handler) => !handler.includes('[') && !prefix.some((path) => handler.startsWith(path)),
    ),
    ...OPENED_BFF_PATHS,
  ].sort();
  return { exact, prefix };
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
    prefix: ['/_next/static/', ...bff.prefix].sort(),
    rendered: [...OPENED_PAGES, '/_next/image'].sort(),
    comingSoon: routes.segments
      .filter((segment) => !opened.has(segment) && segment !== BFF_SEGMENT)
      .sort(),
    jsonComingSoon: routes.segments.filter((segment) => segment === BFF_SEGMENT),
  };
}
