import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';

import { WEB_TRANSIT } from './compose-contract.mjs';
import { API_ROUTE_INCLUDE, WEB_ROUTE_INCLUDE } from './ingress-responses.mjs';
import {
  checkBurst,
  checkErrorLog,
  checkPrivateResponse,
  readRenderLimit,
  RENDER_LIMIT_DRAIN_MS,
} from './ingress-smoke.mjs';
import {
  BFF_SEGMENT,
  CLOSED_BFF_PATHS,
  expectedIngressRoutes,
  OPENED_BFF_PATHS,
  OPENED_BFF_ROOTS,
  OPENED_DYNAMIC_PAGES,
  OPENED_PAGES,
  openedBffRoutes,
  openedPagePrefixes,
  readWebRoutes,
} from './web-routes.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const ingressRoot = resolve(repoRoot, 'infra/user-host/ingress');
const read = (path) => readFileSync(resolve(ingressRoot, path), 'utf8');
const conf = read('conf.d/dormduri.conf');
const headers = read('snippets/headers.conf');
const proxyWeb = read('snippets/proxy-web.conf');
const proxyBff = read('snippets/proxy-bff.conf');
// What both send to Web with: the decoded-path guard and the proxy settings.
const proxyWebPass = read('snippets/proxy-web-pass.conf');
const jsonAnswer = read('snippets/json-answer.conf');
const proxyApi = read('snippets/proxy-api.conf');
const staticPage = read('snippets/static-page.conf');
const dockerfile = read('Dockerfile');
const PAGE_FILES = [
  'coming-soon.html',
  'maintenance.html',
  'not-found.html',
  'too-many-requests.html',
  'unavailable.html',
];
// The JSON nginx answers a BFF request with instead of Web: status, Retry-After, body.
const BFF_ANSWERS = {
  'bff-bad-request': [400, null, '{"status":"bad-request"}'],
  'bff-error': [500, null, '{"status":"unavailable"}'],
  'bff-maintenance': [503, '3600', '{"status":"maintenance"}'],
  'bff-too-large': [413, null, '{"status":"too-large"}'],
  'bff-unavailable': [503, '60', '{"status":"unavailable"}'],
};

// `server { ... }` blocks by brace depth. Comments are removed first so braces in comments do not count.
function serverBlocks(source) {
  const text = source.replace(/#[^\n]*/gu, '');
  const blocks = [];
  const pattern = /(^|\n)\s*server\s*\{/gu;
  let match;
  while ((match = pattern.exec(text))) {
    let depth = 0;
    let index = text.indexOf('{', match.index);
    const start = index;
    for (; index < text.length; index += 1) {
      if (text[index] === '{') depth += 1;
      if (text[index] === '}') depth -= 1;
      if (depth === 0) break;
    }
    blocks.push(text.slice(start + 1, index));
  }
  return blocks;
}

function serverFor(name, { tls }) {
  const matches = serverBlocks(conf).filter(
    (block) =>
      (/server_name\s+([^;]+);/u.exec(block)?.[1].trim().split(/\s+/u) ?? []).includes(name) &&
      /listen 8443 ssl/u.test(block) === tls,
  );
  assert.equal(matches.length, 1, `${name} (tls=${tls}) must have one server block`);
  return matches[0];
}

// location 줄: modifier(=, ^~, ~, 없음), 경로, 본문. 본문은 따옴표 안 중괄호(JSON 응답 본문)를 건너뛰며 끝을 찾는다.
function locations(block) {
  const found = [];
  const pattern = /location\s+(=|\^~|~\*|~)?\s*(\S+)\s*\{/gu;
  let match;
  while ((match = pattern.exec(block))) {
    let index = pattern.lastIndex;
    let quote = null;
    for (; index < block.length; index += 1) {
      const character = block[index];
      if (quote) {
        if (character === quote) quote = null;
      } else if (character === "'" || character === '"') {
        quote = character;
      } else if (character === '}') {
        break;
      }
    }
    found.push({
      modifier: match[1] ?? '',
      path: match[2],
      body: block.slice(pattern.lastIndex, index),
    });
    pattern.lastIndex = index + 1;
  }
  return found;
}

function comingSoonSegments(location) {
  const single = /^\^\/([a-z-]+)\(\?:\/\|\$\)$/u.exec(location.path);
  if (single) return [single[1]];
  const alternatives = /^\^\/\(\?:([a-z|-]+)\)\(\?:\/\|\$\)$/u.exec(location.path);
  assert.ok(alternatives, `unexpected coming-soon pattern: ${location.path}`);
  return alternatives[1].split('|').sort();
}

const apex = serverFor('dormduri.com', { tls: true });
const apexLocations = locations(apex);
const PROXY_WEB = 'include /etc/nginx/snippets/proxy-web.conf;';
const PROXY_BFF = 'include /etc/nginx/snippets/proxy-bff.conf;';
const proxied = apexLocations.filter(
  (location) => location.body.includes(PROXY_WEB) || location.body.includes(PROXY_BFF),
);
const regexLocations = apexLocations.filter((location) => location.modifier === '~');
const comingSoon = regexLocations.filter((location) => location.body.includes('coming-soon.html'));
const jsonComingSoon = regexLocations.filter(
  (location) => !location.body.includes('coming-soon.html'),
);

test('the allow list sends only the opened pages, Next.js assets and the Web metadata files to Web', () => {
  const routes = readWebRoutes(repoRoot);
  assert.deepEqual(
    routes.unknownMetadata,
    [],
    'a new metadata file needs an ingress allow-list decision',
  );
  const expected = expectedIngressRoutes(routes);
  assert.deepEqual(
    proxied
      .filter((location) => location.modifier === '=')
      .map((location) => location.path)
      .sort(),
    expected.exact,
  );
  assert.deepEqual(
    proxied
      .filter((location) => location.modifier === '^~')
      .map((location) => location.path)
      .sort(),
    expected.prefix,
  );
  assert.equal(proxied.length, expected.exact.length + expected.prefix.length);
  // A BFF path answers JSON when Web does not, a screen or a file the static page: each location takes one of the two.
  for (const { path, body } of proxied) {
    const bff = path.startsWith(`/${BFF_SEGMENT}/`);
    assert.equal(body.includes(PROXY_BFF), bff, `${path} BFF answers`);
    assert.equal(body.includes(PROXY_WEB), !bff, `${path} page answers`);
  }
  // proxy_pass appears only through the shared snippet, so no other location reaches Web.
  for (const source of [conf, proxyWeb, proxyBff]) assert.doesNotMatch(source, /proxy_pass/u);
  for (const source of [proxyWeb, proxyBff])
    assert.equal(source.split('include /etc/nginx/snippets/proxy-web-pass.conf;').length, 2);
  assert.doesNotMatch(proxyWebPass, /^\s*error_page/mu);
  // Web gets the normalized path nginx matched, so encoded slashes or dot segments cannot reach an unopened page.
  assert.match(proxyWebPass, /^proxy_pass \$web_upstream\$uri\$is_args\$args;$/mu);
  // $uri is decoded and copied into the upstream request line unescaped, so control characters, spaces, `%`, `?` and `#`
  // must end at nginx before proxy_pass.
  const guard = /^if \(\$uri ~ "\[\\x01-\\x20\\x7F%\?#\]"\) \{\n {2}return 400;\n\}$/mu.exec(
    proxyWebPass,
  );
  assert.ok(guard, 'the decoded-path guard is present');
  assert.ok(guard.index < proxyWebPass.indexOf('proxy_pass '), 'the guard runs before proxy_pass');
});

// Each opening sends its screens and the BFF they call from the browser to Web (#820 Auth part, D-AST12, #1424). An
// opened path that is no Web route would reach Web's not-found instead of nginx's, a new page under an opened segment
// would answer nginx's not-found until the allow list decides it, and a new route under an opened BFF root opens with the
// next ingress unless it is listed closed.
test('the opened pages and BFF paths are Web routes, and every page under an opened segment is opened', () => {
  const routes = readWebRoutes(repoRoot);
  const opened = [...OPENED_PAGES, ...OPENED_DYNAMIC_PAGES];
  for (const page of opened) assert.ok(routes.pages.includes(page), `${page} is a Web page`);
  for (const page of OPENED_PAGES) assert.ok(!page.includes('['), `${page} is one exact path`);
  for (const page of OPENED_DYNAMIC_PAGES) {
    assert.match(page, /^\/[^[\]]+\/\[\w+\]$/u, `${page} ends in its one dynamic segment`);
    const list = page.slice(0, page.indexOf('/['));
    assert.ok(OPENED_PAGES.includes(list), `${list} is opened exactly`);
  }
  for (const path of [...OPENED_BFF_PATHS, ...CLOSED_BFF_PATHS])
    assert.ok(routes.handlers.includes(path), `${path} is a BFF route`);
  for (const root of OPENED_BFF_ROOTS)
    assert.ok(root.startsWith(`/${BFF_SEGMENT}/`) && root.endsWith('/'), root);
  assert.deepEqual(
    routes.handlers.filter((handler) => !handler.startsWith(`/${BFF_SEGMENT}/`)),
    [],
    'every route handler is a BFF route, opened or answered with JSON coming-soon',
  );
  const openedSegments = new Set(opened.map((page) => page.split('/')[1]).filter(Boolean));
  assert.deepEqual(
    routes.pages.filter((page) => openedSegments.has(page.split('/')[1]) && !opened.includes(page)),
    [],
    'a new page under an opened segment needs an ingress decision',
  );
});

// A prefix location ending in `/` that proxies answers the same path without the slash with a 301 to the slash form
// (nginx location docs), and Next.js redirects that back. So each opened BFF prefix opens its path without the slash too.
test('every opened BFF prefix ends in a slash after a dynamic segment and its path without the slash is opened exactly', () => {
  const routes = readWebRoutes(repoRoot);
  const bff = openedBffRoutes(routes);
  assert.deepEqual(bff.prefix, [
    '/api/auth/sessions/',
    '/api/blocks/',
    '/api/enforcements/',
    '/api/notices/',
    '/api/notifications/',
    '/api/reports/',
    '/api/support/tickets/',
  ]);
  for (const prefix of bff.prefix) {
    assert.ok(prefix.endsWith('/'), prefix);
    assert.ok(bff.exact.includes(prefix.slice(0, -1)), `${prefix.slice(0, -1)} is opened exactly`);
    assert.ok(
      routes.handlers.some((handler) => handler.startsWith(prefix) && handler.includes('[')),
      `${prefix} has a dynamic route`,
    );
  }
  for (const closed of CLOSED_BFF_PATHS) {
    assert.ok(!bff.exact.includes(closed), closed);
    assert.ok(!bff.prefix.some((prefix) => closed.startsWith(prefix)), closed);
  }
  const fake = {
    handlers: [
      '/api/auth/a',
      '/api/auth/dev-users',
      '/api/auth/items',
      '/api/auth/items/[id]',
      '/api/auth/items/x',
      '/api/legal/consents',
      '/api/other',
    ],
  };
  assert.deepEqual(openedBffRoutes(fake), {
    exact: ['/api/auth/a', '/api/auth/items', ...OPENED_BFF_PATHS].sort(),
    prefix: ['/api/auth/items/'],
  });
});

test('every Web route the stage does not open is a coming-soon path, and nothing else is', () => {
  const expected = expectedIngressRoutes(readWebRoutes(repoRoot));
  assert.equal(comingSoon.length, 1);
  assert.deepEqual(comingSoonSegments(comingSoon[0]), expected.comingSoon);
  assert.match(comingSoon[0].body, /error_page 503 \/__pages\/coming-soon\.html;\s*return 503;/u);
  assert.equal(regexLocations.length, 2, 'only the page and BFF coming-soon locations use a regex');
});

// The back office lets a revision of a legal document take effect the day after its approval while nobody but the
// operator's invited accounts can sign up (legal-basis LB-R10, line before release). Once the public address takes every
// school address (AUTH_SIGNUP_MODE open, the API default), the notice periods members are promised must be back: 7 and 30
// days. The production sign-up mode is the API compose environment; a missing value is the API default.
function productionSignupMode(compose) {
  const modes = [...compose.matchAll(/^\s+AUTH_SIGNUP_MODE:\s*'?([a-z]+)'?\s*$/gmu)].map(
    (match) => match[1],
  );
  assert.ok(new Set(modes).size <= 1, 'one production sign-up mode');
  return modes[0] ?? 'open';
}

function missingNoticePeriod({ closedSegments, signupMode, source }) {
  const days =
    /LEGAL_NOTICE_DAYS = \{ GENERAL: (?<general>\d+), SIGNIFICANT: (?<significant>\d+) \}/u.exec(
      source,
    )?.groups;
  assert.ok(days, 'LEGAL_NOTICE_DAYS is readable');
  if (closedSegments.includes('signup')) return null;
  const wanted = signupMode === 'allowlist' ? [1, 1] : [7, 30];
  return Number(days.general) === wanted[0] && Number(days.significant) === wanted[1]
    ? null
    : `signup is open in ${signupMode} mode: set LEGAL_NOTICE_DAYS to { GENERAL: ${wanted[0]}, SIGNIFICANT: ${wanted[1]} }`;
}

test('signup opens on the public address with the notice periods its sign-up mode promises', () => {
  const source = readFileSync(
    resolve(repoRoot, 'packages/shared/src/backoffice/legal/notice-period.ts'),
    'utf8',
  );
  const signupMode = productionSignupMode(
    readFileSync(resolve(repoRoot, 'infra/user-host/api/compose.yml'), 'utf8'),
  );
  const closedSegments = comingSoon.flatMap(comingSoonSegments);
  assert.equal(missingNoticePeriod({ closedSegments, signupMode, source }), null);

  const opened = closedSegments.filter((segment) => segment !== 'signup');
  const closed = [...opened, 'signup'];
  const days = (general, significant) =>
    `export const LEGAL_NOTICE_DAYS = { GENERAL: ${general}, SIGNIFICANT: ${significant} }`;
  const missing = (segments, mode, general, significant) =>
    missingNoticePeriod({
      closedSegments: segments,
      signupMode: mode,
      source: days(general, significant),
    }) !== null;
  assert.equal(missing(closed, 'open', 1, 1), false);
  assert.equal(missing(opened, 'allowlist', 1, 1), false);
  assert.equal(missing(opened, 'allowlist', 7, 30), true);
  assert.equal(missing(opened, 'open', 1, 1), true);
  assert.equal(missing(opened, 'open', 7, 1), true);
  assert.equal(missing(opened, 'open', 7, 30), false);
  const compose = (line) => `services:\n  api:\n    environment:\n${line}\n`;
  assert.equal(productionSignupMode(compose('      NODE_ENV: production')), 'open');
  assert.equal(productionSignupMode(compose('      AUTH_SIGNUP_MODE: allowlist')), 'allowlist');
  assert.equal(productionSignupMode(compose("      AUTH_SIGNUP_MODE: 'open'")), 'open');
});

// The BFF prefix stays closed on the public host: there is no public API address (D-AB1), and a browser fetch reads JSON.
test('the BFF prefix answers a JSON coming-soon 503 before reading a body and never reaches Web or API', () => {
  const expected = expectedIngressRoutes(readWebRoutes(repoRoot));
  assert.deepEqual(expected.jsonComingSoon, ['api']);
  assert.equal(jsonComingSoon.length, 1);
  assert.deepEqual(comingSoonSegments(jsonComingSoon[0]), expected.jsonComingSoon);
  const { body } = jsonComingSoon[0];
  assert.match(body, /return 503 '\{"status":"coming-soon"\}';/u);
  assert.match(body, /default_type application\/json;/u);
  assert.match(body, /add_header Retry-After "3600" always;/u);
  assert.match(body, /add_header Cache-Control "no-store" always;/u);
  assert.match(body, /include \/etc\/nginx\/snippets\/headers\.conf;/u);
  assert.doesNotMatch(body, /proxy|snippets\/proxy-/u);
});

// The realtime socket is the one public path that reaches the API, and it is one exact path: a query is not part of the
// match, and `/socket.io` or a path under it is no route.
test('the realtime socket path is one exact path and the only public one that reaches the API', () => {
  const socket = apexLocations.filter((location) => location.path.includes('socket.io'));
  assert.deepEqual(
    socket.map(({ modifier, path }) => ({ modifier, path })),
    [
      { modifier: '=', path: '/socket.io/' },
      { modifier: '=', path: '/socket.io' },
    ],
  );
  const lines = (body) =>
    body
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  assert.deepEqual(lines(socket[0].body), ['include /etc/nginx/snippets/proxy-realtime.conf;']);
  // Without its own answer nginx redirects the slashless path to the proxied one.
  assert.deepEqual(lines(socket[1].body), ['return 404;']);
  // Only this location uses the realtime proxy snippet, and no other public location names the API.
  const users = ['conf.d', 'snippets'].flatMap((directory) =>
    readdirSync(resolve(ingressRoot, directory)).flatMap((name) =>
      [...read(`${directory}/${name}`).matchAll(/^[^#\n]*proxy-realtime\.conf/gmu)].map(
        () => `${directory}/${name}`,
      ),
    ),
  );
  assert.deepEqual(users, ['conf.d/dormduri.conf']);
  assert.doesNotMatch(apex, /api_upstream|proxy-api/u);
  // The API being away is a JSON answer of this ingress, not nginx's own error page.
  const down = apexLocations.filter(({ path }) => path === '@realtime_unavailable');
  assert.equal(down.length, 1);
  assert.deepEqual(lines(down[0].body), [
    'include /etc/nginx/snippets/headers.conf;',
    'add_header Cache-Control "no-store" always;',
    'default_type application/json;',
    `return 503 '{"status":"unavailable"}';`,
  ]);
});

// What the socket proxy sends. The API reads the client address from the one address this listener
// saw, so a value the caller wrote never reaches it; the login cookie stays out because the ticket is the credential; the
// browser's Origin goes on as it came, because the API checks it (D-RT14).
test('the realtime proxy snippet passes one fixed path, the caller address it saw and the Origin untouched', () => {
  const directives = read('snippets/proxy-realtime.conf')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(directives, [
    'include /etc/nginx/snippets/api-upstream.conf;',
    'set $api_upstream http://$api_name:4000;',
    'proxy_pass $api_upstream/socket.io/$is_args$args;',
    'proxy_http_version 1.1;',
    'proxy_set_header Upgrade $http_upgrade;',
    'proxy_set_header Connection "upgrade";',
    'proxy_set_header Host $host;',
    'proxy_set_header X-Request-Id $request_id_or_fallback;',
    'proxy_set_header X-Forwarded-For $remote_addr;',
    'proxy_set_header X-Forwarded-Host $host;',
    'proxy_set_header X-Forwarded-Proto $scheme;',
    'proxy_set_header X-Real-IP "";',
    'proxy_set_header Forwarded "";',
    'proxy_set_header Cookie "";',
    'proxy_set_header Authorization "";',
    'proxy_connect_timeout 5s;',
    'proxy_send_timeout 60s;',
    'proxy_read_timeout 60s;',
    'proxy_intercept_errors off;',
    'error_page 502 504 = @realtime_unavailable;',
  ]);
});

test('the route reader fails closed on conventions it does not map', () => {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-web-routes-'));
  try {
    const app = join(root, 'apps/web/src/app');
    mkdirSync(join(app, 'login'), { recursive: true });
    writeFileSync(join(app, 'login/page.tsx'), '');
    mkdirSync(join(app, 'components'), { recursive: true });
    writeFileSync(join(app, 'components/x.tsx'), '');
    mkdirSync(join(app, '_private'), { recursive: true });
    writeFileSync(join(app, '_private/page.tsx'), '');
    writeFileSync(join(app, 'robots.ts'), '');
    writeFileSync(join(app, 'opengraph-image.png'), '');
    const publicDirectory = join(root, 'apps/web/public');
    mkdirSync(join(publicDirectory, 'og'), { recursive: true });
    writeFileSync(join(publicDirectory, '.gitkeep'), '');
    writeFileSync(join(publicDirectory, 'og/card.png'), '');
    const routes = readWebRoutes(root);
    assert.deepEqual(
      routes.publicFiles,
      ['/og/card.png'],
      'a public file must be on the allow list',
    );
    assert.ok(expectedIngressRoutes(routes).exact.includes('/og/card.png'));
    assert.deepEqual(
      routes.segments,
      ['login'],
      'a directory without page or route, or a private folder, is not a URL',
    );
    assert.deepEqual(routes.metadata, ['/robots.txt']);
    assert.deepEqual(routes.unknownMetadata, ['opengraph-image.png']);
    assert.deepEqual(routes.pages, ['/login'], 'a private folder page is not a URL');
    assert.deepEqual(routes.handlers, []);
    mkdirSync(join(app, '(group)'));
    assert.throws(() => readWebRoutes(root), /unsupported app directory convention/u);
    rmSync(join(app, '(group)'), { recursive: true });
    mkdirSync(join(app, 'login/@panel'));
    assert.throws(
      () => readWebRoutes(root),
      /unsupported app directory convention: \/login\/@panel/u,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('static pages are chosen by error_page internal URIs so every method gets the same page and status', () => {
  // A named location keeps the client method, and nginx answers POST to a static file with 405 (Owner 2026-11-03 D3).
  for (const source of [conf, proxyWeb, proxyBff, staticPage, jsonAnswer])
    assert.doesNotMatch(source, /error_page[^;]*@/u);
  assert.match(apex, /error_page 404 \/__pages\/not-found\.html;/u);
  assert.match(apex, /error_page 500 \/__pages\/unavailable\.html;/u);
  // Maintenance answers the BFF with JSON and every other path with the page.
  assert.match(apex, /error_page 503 \$dormduri_maintenance_answer;/u);
  assert.match(
    conf,
    /^map \$uri \$dormduri_maintenance_answer \{\n {2}~\^\/api\(\?:\/\|\$\) \/__pages\/bff-maintenance;\n {2}default \/__pages\/maintenance\.html;\n\}$/mu,
  );
  assert.match(proxyWeb, /^error_page 500 \/__pages\/unavailable\.html;$/mu);
  assert.match(proxyWeb, /^error_page 502 504 =503 \/__pages\/unavailable\.html;$/mu);
  assert.doesNotMatch(proxyWeb, /bff-/u);
  assert.deepEqual(proxyBff.match(/^error_page .*$/gmu), [
    'error_page 400 /__pages/bff-bad-request;',
    'error_page 413 /__pages/bff-too-large;',
    'error_page 500 /__pages/bff-error;',
    'error_page 502 504 =503 /__pages/bff-unavailable;',
  ]);
  // What Web or the API answered itself reaches the browser as it is.
  for (const source of [conf, proxyWeb, proxyBff, proxyWebPass])
    assert.doesNotMatch(source, /^\s*proxy_intercept_errors/mu);
  const fallback = apexLocations.find(
    (location) => location.modifier === '' && location.path === '/',
  );
  assert.match(fallback.body, /^\s*return 404;\s*$/u);
});

test('nginx answers a BFF request Web does not with JSON of one shape, reached only from inside', () => {
  assert.match(jsonAnswer, /^internal;$/mu);
  assert.match(jsonAnswer, /^include \/etc\/nginx\/snippets\/headers\.conf;$/mu);
  assert.match(jsonAnswer, /^add_header Cache-Control "no-store" always;$/mu);
  assert.match(jsonAnswer, /^default_type application\/json;$/mu);
  for (const [name, [status, retryAfter, body]] of Object.entries(BFF_ANSWERS)) {
    const location = apexLocations.find((item) => item.path === `/__pages/${name}`);
    assert.equal(location?.modifier, '=', name);
    assert.deepEqual(
      location.body
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      [
        // Over HTTP/2 nginx measures the body again in the location that answers, and its own 413 would replace this one.
        ...(name === 'bff-too-large' ? ['client_max_body_size 0;'] : []),
        'include /etc/nginx/snippets/json-answer.conf;',
        ...(retryAfter ? [`add_header Retry-After "${retryAfter}" always;`] : []),
        `return ${status} '${body}';`,
      ],
      name,
    );
  }
});

test('the page files are served only internally and each is wired to one page location', () => {
  assert.deepEqual(readdirSync(resolve(ingressRoot, 'html')).sort(), PAGE_FILES);
  const pageLocations = apexLocations.filter((location) => location.path.startsWith('/__pages/'));
  assert.deepEqual(
    pageLocations
      .filter((location) => location.modifier === '=')
      .map((location) => location.path)
      .sort(),
    [...PAGE_FILES, ...Object.keys(BFF_ANSWERS)].map((name) => `/__pages/${name}`).sort(),
  );
  for (const file of PAGE_FILES) {
    const location = pageLocations.find((item) => item.path === `/__pages/${file}`);
    assert.match(location.body, /include \/etc\/nginx\/snippets\/static-page\.conf;/u);
  }
  assert.match(
    pageLocations.find((location) => location.modifier === '^~')?.body ?? '',
    /^\s*internal;\s*$/u,
  );
  assert.match(staticPage, /^internal;$/mu);
  assert.match(staticPage, /^root \/usr\/share\/nginx\/dormduri;$/mu);
  assert.match(dockerfile, /^COPY html\/ \/usr\/share\/nginx\/dormduri\/__pages\/$/mu);
});

test('Retry-After goes with the 503 pages only', () => {
  const body = (file) =>
    apexLocations.find((location) => location.path === `/__pages/${file}`).body;
  assert.match(body('coming-soon.html'), /add_header Retry-After "\d+" always;/u);
  assert.match(body('maintenance.html'), /add_header Retry-After "\d+" always;/u);
  assert.match(
    body('unavailable.html'),
    /add_header Retry-After \$dormduri_unavailable_retry_after always;/u,
  );
  assert.doesNotMatch(body('not-found.html'), /Retry-After/u);
  // The unavailable page also answers nginx's own 500; the map sends Retry-After only with 503.
  assert.match(
    conf,
    /map \$status \$dormduri_unavailable_retry_after \{\s*503 \d+;\s*default '';\s*\}/u,
  );
  assert.match(staticPage, /^add_header Cache-Control "no-store" always;$/mu);
});

// Rendered requests cost Web CPU and an API read each, so one address that sends many of them is answered by nginx
// before Web (D-LC17). Assets, metadata files, health and the private listener stay outside the limit.
const LIMIT_RENDERED = 'include /etc/nginx/snippets/limit-rendered.conf;';
const limitRendered = () => read('snippets/limit-rendered.conf');

function renderLocations() {
  const routes = readWebRoutes(repoRoot);
  const files = new Set([
    ...routes.metadata,
    ...routes.publicFiles,
    ...expectedIngressRoutes(routes).bff.exact,
    ...expectedIngressRoutes(routes).bff.prefix,
    '/_next/static/',
  ]);
  return proxied.filter((location) => !files.has(location.path));
}

test('every rendered Web location includes the render limit before proxy-web, and nothing else does', () => {
  const rendered = renderLocations();
  assert.deepEqual(
    rendered.map((location) => location.path).sort(),
    [...OPENED_PAGES, ...openedPagePrefixes(), '/_next/image'].sort(),
  );
  for (const location of rendered) {
    const limit = location.body.indexOf(LIMIT_RENDERED);
    assert.ok(limit >= 0, `${location.path} includes the render limit`);
    assert.ok(limit < location.body.indexOf(PROXY_WEB), `${location.path} limits before proxy-web`);
  }
  for (const location of apexLocations.filter((item) => !rendered.includes(item))) {
    assert.ok(!location.body.includes(LIMIT_RENDERED), `${location.path} stays outside the limit`);
  }
  // Only the rendered locations of the public server: not the HTTP, other host or private listener blocks.
  assert.equal(conf.split(LIMIT_RENDERED).length - 1, rendered.length);
  for (const source of [
    headers,
    proxyWeb,
    proxyBff,
    proxyWebPass,
    proxyApi,
    staticPage,
    jsonAnswer,
  ]) {
    assert.doesNotMatch(source, /limit_(?:req|conn)/u);
  }
});

test('the render limit keys on the client address at 10 per second, a burst of 100 and 20 connections', () => {
  // Zones are http level: no server block defines one.
  assert.match(
    conf,
    /^limit_req_zone \$binary_remote_addr zone=dormduri_rendered:10m rate=10r\/s;$/mu,
  );
  assert.match(conf, /^limit_conn_zone \$binary_remote_addr zone=dormduri_rendered_conn:10m;$/mu);
  for (const block of serverBlocks(conf)) assert.doesNotMatch(block, /limit_(?:req|conn)_zone/u);
  const snippet = limitRendered();
  assert.match(snippet, /^limit_req zone=dormduri_rendered burst=100 nodelay;$/mu);
  assert.match(snippet, /^limit_conn dormduri_rendered_conn 20;$/mu);
  assert.match(snippet, /^limit_req_status 429;$/mu);
  assert.match(snippet, /^limit_conn_status 429;$/mu);
  assert.match(snippet, /^error_page 429 \/__pages\/too-many-requests\.html;$/mu);
  // No forwarded header decides the key: a caller could write any value there.
  assert.doesNotMatch(`${conf}\n${snippet}`, /limit_\w+_zone \$(?:http_|proxy_add_)/u);
});

// The image smoke reads the limit values from the config and waits for the bucket to empty around its burst.
test('the smoke burst judges against the config values and waits long enough for the bucket to empty', () => {
  const limit = readRenderLimit(repoRoot);
  assert.deepEqual(limit, { ratePerSecond: 10, burst: 100 });
  assert.ok(RENDER_LIMIT_DRAIN_MS > (limit.burst / limit.ratePerSecond) * 1000);
  const judge = (accepted, elapsedMs, limited = true) =>
    checkBurst({ limited, accepted, elapsedMs }, limit);
  assert.deepEqual(judge(101, 0), []);
  assert.deepEqual(judge(103, 0), []);
  assert.deepEqual(judge(113, 1_000), []);
  assert.match(judge(100, 0)[0], /fewer than 101/u);
  assert.match(judge(104, 0)[0], /more than 103/u);
  assert.match(judge(114, 1_000)[0], /more than 113/u);
  assert.match(judge(400, 2_000, false)[0], /no 429 after 400 accepted requests/u);
});

// The ingress answers the three public pages and the Web's named files from a stored answer, so a crowd of visitors does
// not take the Web's CPU from login (#1710). Everything a visitor or a moment can change stays outside the store.
const REUSE_PAGE = 'include /etc/nginx/snippets/reuse-page.conf;';
const REUSE_FILE = 'include /etc/nginx/snippets/reuse-file.conf;';
const reusePage = () => read('snippets/reuse-page.conf');
const reuseFile = () => read('snippets/reuse-file.conf');
const STORED_PAGES = ['/', '/privacy', '/terms'];

// Reads one `map` of the config and answers it as nginx does: an exact value first, then the patterns in order.
function nginxMap(variable) {
  const block = new RegExp(`^map (\\S+) \\$${variable} \\{\\n([\\s\\S]*?)^\\}$`, 'mu').exec(conf);
  assert.ok(block, `${variable} map`);
  const unquote = (text) => text.replace(/^(['"])(.*)\1$/u, '$2');
  const rows = block[2]
    .split('\n')
    .map((line) => line.replace(/^\s*#.*$/u, '').trim())
    .filter(Boolean)
    .map((line) => /^("[^"]*"|'[^']*'|\S+)\s+("[^"]*"|'[^']*'|\S+);$/u.exec(line))
    .map((row) => ({ when: unquote(row[1]), then: unquote(row[2]) }));
  return {
    source: unquote(block[1]),
    answer(value) {
      const exact = rows.find((row) => row.when === value && row.when !== 'default');
      if (exact) return exact.then;
      for (const row of rows.filter((item) => item.when.startsWith('~'))) {
        const insensitive = row.when.startsWith('~*');
        const match = new RegExp(
          row.when.slice(insensitive ? 2 : 1),
          insensitive ? 'iu' : 'u',
        ).exec(value);
        if (match)
          return row.then.replace(
            /\$\{?(\w+)\}?/gu,
            (whole, name) => match.groups?.[name] ?? whole,
          );
      }
      const rest = rows.find((row) => row.when === 'default')?.then ?? '';
      return rest === unquote(block[1]) ? value : rest;
    },
  };
}

test('only the three public pages and the Next.js files are answered from a stored answer', () => {
  const including = (snippet) =>
    apexLocations
      .filter((location) => location.body.includes(snippet))
      .map((location) => location.path);
  assert.deepEqual(including(REUSE_PAGE).sort(), STORED_PAGES);
  assert.deepEqual(including(REUSE_FILE), ['/_next/static/']);
  // No other server block stores an answer, and nothing stores one outside the two snippets.
  assert.equal(conf.split(REUSE_PAGE).length - 1, STORED_PAGES.length);
  assert.equal(conf.split(REUSE_FILE).length - 1, 1);
  for (const source of [
    headers,
    proxyWeb,
    proxyBff,
    proxyWebPass,
    proxyApi,
    staticPage,
    jsonAnswer,
  ])
    assert.doesNotMatch(source, /proxy_cache/u);
  assert.doesNotMatch(conf, /^\s*proxy_cache(?!_path)/mu);
  // A stored page is still counted against the address that asks for it.
  for (const location of apexLocations.filter((item) => item.body.includes(REUSE_PAGE)))
    assert.ok(location.body.indexOf(LIMIT_RENDERED) < location.body.indexOf(REUSE_PAGE));
  // The browser starts its own trace on exactly these pages: their HTML names the trace of the one render.
  const web = readFileSync(
    resolve(repoRoot, 'apps/web/src/observability/sentry/stored-pages.ts'),
    'utf8',
  );
  const list = /STORED_PAGES[^=]*= \[([^\]]*)\]/u.exec(web)?.[1];
  assert.deepEqual(
    [...(list ?? '').matchAll(/'([^']+)'/gu)].map((match) => match[1]).sort(),
    STORED_PAGES,
  );
});

test('a stored page lives five seconds, for one Web, one side of midnight in Seoul and one encoding', () => {
  const snippet = reusePage();
  assert.match(snippet, /^proxy_cache dormduri_pages;$/mu);
  assert.match(
    snippet,
    /^proxy_cache_key "\$web_name\|\$dormduri_store_day\|\$uri\|\$dormduri_store_encoding";$/mu,
  );
  // Only a 200 is stored: no error, redirect or not-found page.
  assert.deepEqual(snippet.match(/^proxy_cache_valid .*$/gmu), ['proxy_cache_valid 200 5s;']);
  // The Web marks these pages no-store for browsers; that header still reaches them. Set-Cookie stays a reason not to store.
  assert.match(snippet, /^proxy_ignore_headers Cache-Control Expires Vary;$/mu);
  // The browser SDK continues a trace named in this header as well as in the HTML.
  assert.match(snippet, /^proxy_hide_header Server-Timing;$/mu);
  // The last answer is given only while its replacement is being drawn, never in place of a Web that is down or failed.
  assert.match(snippet, /^proxy_cache_lock on;$/mu);
  assert.match(snippet, /^proxy_cache_use_stale updating;$/mu);
  assert.doesNotMatch(snippet, /background_update/u);
  assert.match(
    conf,
    /^proxy_cache_path \/tmp\/pages levels=1 keys_zone=dormduri_pages:1m max_size=2m inactive=10s use_temp_path=off;$/mu,
  );
});

test('a version takes effect at midnight in Seoul on a page drawn after it', () => {
  const day = nginxMap('dormduri_store_day');
  assert.equal(day.source, '$time_iso8601');
  // The image sets no time zone, so the clock nginx writes is UTC: 15:00 is midnight in Seoul.
  assert.doesNotMatch(dockerfile, /\bTZ\b/u);
  const before = day.answer('2027-01-02T14:59:59+00:00');
  const after = day.answer('2027-01-02T15:00:00+00:00');
  assert.notEqual(before, after);
  assert.equal(day.answer('2027-01-02T14:59:54+00:00'), before);
  assert.equal(day.answer('2027-01-02T15:00:04+00:00'), after);
  assert.notEqual(day.answer('2027-01-03T14:59:59+00:00'), before);
  assert.notEqual(day.answer('2027-01-03T15:00:00+00:00'), after);
  // A clock in another zone would put midnight elsewhere: then no second's answer is used in the next.
  assert.notEqual(day.answer('2027-01-03T00:00:00+09:00'), day.answer('2027-01-03T00:00:01+09:00'));
});

test('a request that can get another answer is neither stored nor answered from the store', () => {
  const skip = nginxMap('dormduri_store_skip');
  assert.equal(
    skip.source,
    '$dormduri_store_off$dormduri_store_method$dormduri_store_cookie$http_rsc$dormduri_store_query',
  );
  assert.equal(skip.answer(''), '');
  const method = nginxMap('dormduri_store_method');
  assert.equal(method.source, '$request_method');
  assert.deepEqual(['GET', 'HEAD', 'POST', 'OPTIONS'].map(method.answer), ['', '', '1', '1']);
  assert.equal(skip.answer('a=b'), '1');
  // A visitor who came before keeps one cookie that only the visit signal reads, and the pages draw the same with it.
  // Beside any other cookie, such as a login, the request goes to the Web.
  const cookie = nginxMap('dormduri_store_cookie');
  assert.equal(cookie.source, '$http_cookie');
  const contract = readdirSync(resolve(repoRoot, 'packages/product-metrics/contract/src'), {
    recursive: true,
  })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map((file) =>
      readFileSync(resolve(repoRoot, 'packages/product-metrics/contract/src', file), 'utf8'),
    )
    .join('\n');
  const entry = /ENTRY_SOURCE_COOKIE_NAME = '([^']+)'/u.exec(contract)[1];
  assert.equal(cookie.answer(''), '');
  assert.equal(cookie.answer(`${entry}=SEARCH.LANDING.-.2027-01-02.2027-01-02.visited`), '');
  for (const others of [
    '__Host-auth-token=a',
    `${entry}=a; __Host-auth-token=b`,
    `__Host-auth-token=b; ${entry}=a`,
    `${entry}x=a`,
    `x${entry}=a`,
  ])
    assert.equal(cookie.answer(others), '1', others);
  // `?version=` opens another version and a missing one answers 404: a legal address with a query goes to the Web.
  const query = nginxMap('dormduri_store_query');
  assert.equal(query.source, '$uri?$args');
  assert.equal(query.answer('/?utm_source=poster'), '');
  assert.equal(query.answer('/privacy?'), '');
  for (const address of ['/privacy?version=2026-11-01', '/terms?version=', '/terms?x=1'])
    assert.notEqual(query.answer(address), '', address);
});

test('one host file turns the store off without a reload', () => {
  const at = (text) => {
    assert.equal(apex.split(text).length, 2, text);
    return apex.indexOf(text);
  };
  const reset = at("set $dormduri_store_off '';");
  const flag =
    /if \(-f \/run\/dormduri-mode\/store-off\) \{\s*set \$dormduri_store_off 1;\s*\}/u.exec(apex);
  assert.ok(flag && reset < flag.index);
});

test('a stored answer is asked for without anything the visitor sent, and every other request goes to the Web as it came', () => {
  // One visitor's request draws the answer everyone gets, so nothing in it may reach the Web: a header can change the
  // answer, and the HTML holds the query it was asked with (#1710).
  const own = 'include /etc/nginx/snippets/reuse-request.conf;';
  const lines = (path) =>
    read(path)
      .split('\n')
      .filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(lines('snippets/reuse-request.conf'), [
    'proxy_pass_request_headers off;',
    'proxy_pass_request_body off;',
    // Without this nginx still names the length of the body it drops, and the Web waits for it.
    'proxy_set_header Content-Length "";',
    "set $args '';",
    // proxy-web-pass.conf sends this number, and a visitor can write it.
    'set $request_id_or_fallback $request_id;',
  ]);
  for (const snippet of [reusePage(), reuseFile()]) assert.equal(snippet.split(own).length, 2);
  // A request that is not stored leaves before the query is dropped, for a location that changes nothing of it. That
  // location counts it against its address, and answers for a Web that is down as the other pages do.
  const page = reusePage();
  const leave =
    /^error_page 418 = @drawn_page;\nrecursive_error_pages on;\nif \(\$dormduri_store_skip\) \{\n {2}return 418;\n\}$/mu.exec(
      page,
    );
  assert.ok(leave && leave.index < page.indexOf(own));
  const drawn = apexLocations.find((location) => location.path === '@drawn_page');
  assert.equal(drawn?.body.trim(), 'include /etc/nginx/snippets/draw-page.conf;');
  assert.deepEqual(lines('snippets/draw-page.conf'), [LIMIT_RENDERED, PROXY_WEB]);
});

test('the Web answers the store in the encoding the answer is kept under', () => {
  const encoding = nginxMap('dormduri_store_encoding');
  assert.equal(encoding.source, '$http_accept_encoding');
  for (const value of ['gzip', 'gzip, deflate, br, zstd', 'br, GZIP;q=0.5'])
    assert.equal(encoding.answer(value), 'gzip', value);
  for (const value of ['', 'br', 'deflate', 'gzip;q=0', 'br, gzip; q=0.0, identity'])
    assert.equal(encoding.answer(value), '', value);
  for (const snippet of [reusePage(), reuseFile()])
    assert.match(snippet, /^proxy_set_header Accept-Encoding \$dormduri_store_encoding;$/mu);
});

test('only scripts and styles, whose name follows their content, are stored, compressed, within the room of the container', () => {
  const snippet = reuseFile();
  assert.match(snippet, /^proxy_cache dormduri_files;$/mu);
  assert.match(snippet, /^proxy_cache_key "\$uri";$/mu);
  assert.deepEqual(snippet.match(/^proxy_cache_valid .*$/gmu), ['proxy_cache_valid 200 1h;']);
  assert.match(snippet, /^proxy_cache_lock on;$/mu);
  assert.doesNotMatch(snippet, /use_stale/u);
  assert.match(snippet, /^proxy_cache_bypass \$dormduri_file_skip;$/mu);
  assert.match(snippet, /^proxy_no_cache \$dormduri_file_skip;$/mu);
  const skip = nginxMap('dormduri_file_skip');
  assert.equal(skip.source, '$dormduri_store_off$dormduri_store_encoding:$uri');
  assert.equal(skip.answer('1gzip:/_next/static/chunks/0a1b.js'), '1');
  assert.equal(skip.answer('gzip:/_next/static/chunks/0a1b.js'), '');
  assert.equal(skip.answer('gzip:/_next/static/chunks/0a1b.css'), '');
  // Fonts and pictures together outgrow the room this store has, so the Web answers them.
  for (const other of [
    'gzip:/_next/static/media/NotoSansKR.latin.2q2x.woff2',
    'gzip:/_next/static/media/hero.0a1b.webp',
    ':/_next/static/chunks/0a1b.js',
    'gzip:/_next/static/open-source-licenses.txt',
    'gzip:/_next/static/build-id/_buildManifest.js',
  ])
    assert.equal(skip.answer(other), '1', other);
  // nginx trims a store to its size a while after it grew, so the two sizes stay well under the tmpfs they share.
  const size = (zone) =>
    Number(new RegExp(`keys_zone=${zone}:\\S+ max_size=(\\d+)m `, 'u').exec(conf)?.[1]);
  const compose = readFileSync(resolve(repoRoot, 'infra/user-host/compose.yml'), 'utf8');
  const room = Number(/^ {2}ingress:[\s\S]*?- \/tmp:size=(\d+)m/mu.exec(compose)[1]);
  assert.ok(size('dormduri_pages') + size('dormduri_files') <= room / 2);
});

test('the 429 page tells the client when to retry', () => {
  const page = apexLocations.find(
    (location) => location.path === '/__pages/too-many-requests.html',
  );
  assert.equal(page?.modifier, '=');
  assert.match(page.body, /include \/etc\/nginx\/snippets\/static-page\.conf;/u);
  assert.match(page.body, /add_header Retry-After "10" always;/u);
});

test('the static page CSP allows exactly the shared inline style and data: images', () => {
  const styles = PAGE_FILES.map(
    (file) =>
      /<style>([\s\S]*?)<\/style>/u.exec(
        readFileSync(resolve(ingressRoot, 'html', file), 'utf8'),
      )[1],
  );
  assert.equal(new Set(styles).size, 1);
  const hash = createHash('sha256').update(styles[0]).digest('base64');
  const csp = /add_header Content-Security-Policy "([^"]+)" always;/u.exec(staticPage)?.[1];
  assert.equal(
    csp,
    `default-src 'none'; style-src 'sha256-${hash}'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  );
});

test('every response carries noindex and the TLS servers carry the security headers', () => {
  for (const header of [
    /^add_header Strict-Transport-Security "max-age=604800" always;$/mu,
    /^add_header X-Robots-Tag "noindex" always;$/mu,
    /^add_header X-Content-Type-Options "nosniff" always;$/mu,
    /^add_header X-Frame-Options "DENY" always;$/mu,
    /^add_header Referrer-Policy "strict-origin-when-cross-origin" always;$/mu,
  ]) {
    assert.match(headers, header);
  }
  for (const block of [apex, serverFor('www.dormduri.com', { tls: true })]) {
    assert.match(block, /include \/etc\/nginx\/snippets\/headers\.conf;/u);
    assert.match(block, /include \/etc\/nginx\/snippets\/tls\.conf;/u);
  }
  // Locations with their own add_header do not inherit the server headers, so each of them includes the headers again
  // (static-page.conf and json-answer.conf include headers.conf).
  for (const location of apexLocations.filter((item) => /add_header/u.test(item.body))) {
    assert.match(
      location.body,
      /include \/etc\/nginx\/snippets\/(?:static-page|json-answer|headers)\.conf;/u,
      location.path,
    );
  }
  assert.match(staticPage, /^include \/etc\/nginx\/snippets\/headers\.conf;$/mu);
  assert.match(
    serverFor('dormduri.com', { tls: false }),
    /add_header X-Robots-Tag "noindex" always;/u,
  );
  assert.match(proxyWebPass, /^proxy_hide_header X-Powered-By;$/mu);
});

test('maintenance mode answers every outside path and skips the internal page requests it redirects to', () => {
  const head = apex.slice(0, apex.indexOf('location'));
  assert.match(
    head,
    /set \$dormduri_maintenance '';\s*if \(-f \/run\/dormduri-mode\/maintenance\) \{\s*set \$dormduri_maintenance on;\s*\}\s*if \(\$uri ~ \^\/__pages\/\) \{\s*set \$dormduri_maintenance '';\s*\}\s*if \(\$dormduri_maintenance\) \{\s*return 503;\s*\}/u,
  );
});

test('unknown hosts are closed, HTTP only serves ACME and redirects, and the private listener never reaches Web', () => {
  const blocks = serverBlocks(conf);
  assert.ok(
    blocks.some((block) =>
      /listen 8080 default_server;\s*server_name _;\s*return 444;/u.test(block),
    ),
  );
  assert.ok(
    blocks.some((block) =>
      /listen 8443 ssl default_server;\s*server_name _;\s*ssl_reject_handshake on;/u.test(block),
    ),
  );
  const http = serverFor('dormduri.com', { tls: false });
  assert.deepEqual(
    locations(http).map((location) => location.path),
    ['/.well-known/acme-challenge/', '/'],
  );
  assert.match(http, /return 301 https:\/\/dormduri\.com\$request_uri;/u);
  const privateListener = blocks.find((block) => /listen 8081;/u.test(block));
  assert.deepEqual(
    locations(privateListener).map((location) => location.path),
    ['/__ingress/health', '^/internal(?:/|$)', '/', '@api_unavailable'],
  );
  // The private listener sends to API only, never to Web.
  assert.doesNotMatch(privateListener, /proxy-web|web_upstream/u);
  assert.match(
    locations(privateListener).find((location) => location.path === '/').body,
    /^\s*include \/etc\/nginx\/snippets\/proxy-api\.conf;\s*$/u,
  );
  assert.match(privateListener, /return 503 '\{"status":"unavailable"\}';/u);
});

// The private listener accepts the Web container address and loopback (the container healthcheck) only; any other peer, such as
// a container on the API transit, gets 403. It listens on every address so nginx starts even if a network is attached after
// the container starts. API operation paths stay closed.
test('the private listener accepts only the Web container and loopback and sends nothing but API requests to API', () => {
  const privateListener = serverBlocks(conf).find((block) => /listen 8081;/u.test(block));
  assert.deepEqual(
    [...privateListener.matchAll(/^\s*listen ([^;]+);/gmu)].map((match) => match[1]),
    ['8081'],
  );
  assert.deepEqual(
    [...privateListener.matchAll(/^\s*(allow|deny) ([^;]+);/gmu)].map(
      (match) => `${match[1]} ${match[2]}`,
    ),
    [`allow ${WEB_TRANSIT.web}`, `allow ${WEB_TRANSIT.webBeside}`, 'allow 127.0.0.1', 'deny all'],
  );
  // 대소문자를 구분하지 않는 regex라 `/INTERNAL/metrics`처럼 바꾼 경로도 닫힌다(API router는 대소문자를 구분하지 않는다).
  const internal = locations(privateListener).find(
    (location) => location.path === '^/internal(?:/|$)',
  );
  assert.equal(internal.modifier, '~*');
  assert.match(internal.body, /return 404 '\{"status":"not-found"\}';/u);
  assert.match(
    proxyApi,
    /^include \/etc\/nginx\/snippets\/api-upstream\.conf;\nset \$api_upstream http:\/\/\$api_name:4000;$/mu,
  );
  assert.match(proxyApi, /^proxy_pass \$api_upstream;$/mu);
  assert.equal([...proxyApi.matchAll(/^proxy_pass /gmu)].length, 1);
  // Forwarding trust (#1137): only the Web peer reaches this listener, and the Web BFF sends the single client IP the
  // public edge wrote. The listener passes that value on as is, never appending the Web peer address, and clears the
  // other client address headers. The API reads it only once the promotion that opens signup and login trusts the API
  // transit dynamic range this listener gets its address from (compose-contract.mjs apiForwardingTrustProblems).
  assert.deepEqual(
    [...proxyApi.matchAll(/^proxy_set_header X-Forwarded-For ([^;]+);$/gmu)].map(
      (match) => match[1],
    ),
    ['$http_x_forwarded_for'],
  );
  const directives = (source) => source.replace(/#[^\n]*/gu, '');
  assert.doesNotMatch(
    directives(proxyApi),
    /\$proxy_add_x_forwarded_for|\$remote_addr|\$realip_remote_addr/u,
  );
  assert.doesNotMatch(
    directives(read('nginx.conf') + conf),
    /^\s*(?:real_ip_header|set_real_ip_from)\b/mu,
  );
  for (const header of ['X-Real-IP', 'Forwarded', 'X-Forwarded-Host', 'X-Forwarded-Proto'])
    assert.match(proxyApi, new RegExp(`^proxy_set_header ${header} "";$`, 'mu'), header);
  assert.match(proxyApi, /^error_page 502 503 504 = @api_unavailable;$/mu);
  assert.match(proxyApi, /^proxy_intercept_errors off;$/mu);
});

// The runtime smoke judges what reached the API stub: the X-Forwarded-For the Web peer sent, as is, and nothing else.
test('the private listener smoke accepts only the Web X-Forwarded-For value as is at the API', () => {
  const testCase = {
    from: 'web',
    api: 'stub',
    path: '/api/legal/documents/active-bundle',
    expect: { status: 200, api: true, forwardedFor: '203.0.113.9' },
  };
  const reached = (fields) => ({
    raw: 'raw',
    status: 200,
    contentType: 'application/json',
    stubUri: testCase.path,
    body: '{"stub":"api"}',
    forwardedFor: null,
    realIp: null,
    ...fields,
  });
  assert.deepEqual(checkPrivateResponse(testCase, reached({ forwardedFor: '203.0.113.9' })), []);
  for (const fields of [
    { forwardedFor: '203.0.113.9, 10.217.10.2' },
    { forwardedFor: null },
    { forwardedFor: '203.0.113.9', realIp: '203.0.113.9' },
  ])
    assert.notDeepEqual(
      checkPrivateResponse(testCase, reached(fields)),
      [],
      JSON.stringify(fields),
    );
  const withoutHeader = { ...testCase, expect: { status: 200, api: true } };
  assert.deepEqual(checkPrivateResponse(withoutHeader, reached({})), []);
  assert.notDeepEqual(
    checkPrivateResponse(withoutHeader, reached({ forwardedFor: '10.217.10.2' })),
    [],
  );
});

test('the ingress image pins its base by digest and runs as the unprivileged nginx user', () => {
  assert.match(dockerfile, /^FROM nginx:[A-Za-z0-9._-]+@sha256:[a-f0-9]{64}$/mu);
  assert.equal([...dockerfile.matchAll(/^FROM /gmu)].length, 1);
  assert.match(dockerfile, /^USER 101:101$/mu);
  assert.match(dockerfile, /^ENTRYPOINT \[\]$/mu);
  assert.match(read('nginx.conf'), /^\s*server_tokens off;$/mu);
});

// Access log rows are operations logs (OO-R1): the client address is masked to IPv4 /24 or IPv6 /48, the request keeps
// method, path without the query string and protocol, and the referer is not kept.
test('the access log keeps a masked client prefix and the path without query string or referer', () => {
  const nginx = read('nginx.conf');
  const format = /log_format main ((?:'[^']*'\s*)+);/u.exec(nginx)?.[1].replace(/'\s*'/gu, '');
  assert.ok(format, 'log_format main is defined');
  assert.equal(
    format,
    `'$dormduri_client_prefix - [$time_local] "$request_method $dormduri_log_path $server_protocol" $status $body_bytes_sent "$http_user_agent" "$http_x_request_id"'`,
  );
  for (const forbidden of [
    '$remote_addr',
    '$request ',
    '$request_uri',
    '$http_referer',
    '$args',
    '$query_string',
  ])
    assert.ok(!format.includes(forbidden), forbidden);
  assert.match(
    nginx,
    /map \$remote_addr \$dormduri_client_prefix \{\n(?:\s+"[^"]+" \$\w+[.:]\S*;\n)+\s+"~\^::" ::\/48;\n\s+default -;\n\s+\}/u,
  );
  assert.match(
    nginx,
    /map \$request_uri \$dormduri_log_path \{\s*~\^\(\?<path>\[\^\?\]\*\) \$path;\s*default -;\s*\}/u,
  );
  assert.equal([...nginx.matchAll(/^\s*access_log /gmu)].length, 1);
  // error log 줄에는 nginx가 원본 client 주소·query가 붙은 요청 줄·referrer를 붙인다. 요청 문맥 오류(warn·error·crit)를 쓰지
  // 않도록 alert 이상만 남긴다(Owner 2026-11-10). 다른 파일은 error_log를 다시 정하지 않는다.
  assert.deepEqual(
    [...nginx.matchAll(/^\s*error_log ([^;]+);/gmu)].map((match) => match[1]),
    ['/dev/stderr alert'],
  );
  for (const source of [conf, proxyWeb, proxyApi, staticPage, headers])
    assert.doesNotMatch(source, /error_log/u);
  assert.match(nginx, /^\s*access_log \/dev\/stdout main;$/mu);
  for (const source of [conf, proxyWeb, proxyApi, staticPage, headers])
    assert.doesNotMatch(source, /access_log (?!off;)/u);
});

// smoke의 error log 판정: nginx가 Web 무응답 때 쓰는 error 줄 모양(요청 문맥 포함)과 alert 미만 줄을 잡는다.
test('the smoke error log check rejects request context and lines below alert', () => {
  assert.deepEqual(checkErrorLog('').problems, []);
  assert.deepEqual(
    checkErrorLog('2026/11/10 15:10:17 [alert] 1#1: unknown process 47 exited on signal 13\n')
      .problems,
    [],
  );
  const upstream =
    '2026/11/10 15:10:44 [error] 7#7: *3 web could not be resolved (3: Host not found), client: 192.0.2.10, ' +
    'server: dormduri.com, request: "GET /privacy?probe=1 HTTP/2.0", host: "dormduri.com", ' +
    'referrer: "https://referer.invalid/from?token=probe"';
  const problems = checkErrorLog(`${upstream}\n`).problems;
  assert.equal(problems.length, 3);
  assert.ok(problems.every((problem) => !problem.includes('192.0.2.10')));
  assert.match(
    checkErrorLog('2026/11/10 [warn] 7#7: an upstream response is buffered\n').problems[0],
    /below alert/u,
  );
});

// The API name both proxy snippets use: the service name `api`, or the one name the API deploy document writes while two
// API containers run. Nothing else sets it, and the confirm listener answers from the same snippet without the API.
test('the API name is the service name or the one the deploy wrote, and only the container itself can ask for it', () => {
  const directives = (path) =>
    read(path)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(directives('snippets/api-upstream.conf'), [
    'set $api_name api;',
    `include ${API_ROUTE_INCLUDE};`,
  ]);
  const files = [
    'conf.d/dormduri.conf',
    ...readdirSync(resolve(ingressRoot, 'snippets')).map((name) => `snippets/${name}`),
  ];
  assert.deepEqual(
    files.filter((path) =>
      directives(path).some((line) => /\bset \$api_name\b|\/run\/dormduri-mode\/api/u.test(line)),
    ),
    ['snippets/api-upstream.conf'],
  );
  // The host file is one line of the same form, written next to the maintenance flag the ingress already mounts.
  const rollout = readFileSync(resolve(repoRoot, 'infra/user-host/api/ssm/rollout.sh'), 'utf8');
  assert.match(rollout, /^upstream_file=\$\{base\}\/mode\/api-upstream\.conf$/mu);
  assert.match(rollout, /printf 'set \$api_name %s;\\n' "\$1"/u);
  const compose = readFileSync(resolve(repoRoot, 'infra/user-host/compose.yml'), 'utf8');
  assert.match(compose, /^\s*- \/opt\/dormduri\/mode:\/run\/dormduri-mode:ro$/mu);

  const confirm = serverBlocks(conf).find((block) => /listen 127\.0\.0\.1:8082;/u.test(block));
  assert.deepEqual(
    [...confirm.matchAll(/^\s*listen ([^;]+);/gmu)].map((match) => match[1]),
    ['127.0.0.1:8082'],
  );
  assert.deepEqual(
    locations(confirm).map((location) => location.path),
    ['/__ingress/api-upstream', '/'],
  );
  assert.match(
    locations(confirm)[0].body,
    /^\s*include \/etc\/nginx\/snippets\/api-upstream\.conf;\s*default_type text\/plain;\s*return 200 "api-upstream=\$api_name";\s*$/u,
  );
  assert.doesNotMatch(confirm, /proxy_pass|proxy-/u);
});

// Node.js fetch (undici) uses an idle connection again for up to 4 seconds. A reload must keep it open longer than that,
// and a last request on it still has the 30 seconds the private listener allows before the old API stops.
test('a reload keeps the idle connections of the Web long enough, and the old API outlives a request on them', () => {
  const kept = Number(/^\s*keepalive_min_timeout (\d+)s;$/mu.exec(read('nginx.conf'))?.[1]);
  const wait = Number(
    /^ {2}sleep (\d+)$/mu.exec(
      readFileSync(resolve(repoRoot, 'infra/user-host/api/ssm/rollout.sh'), 'utf8').split(
        'retire_old_api() {',
      )[1],
    )?.[1],
  );
  const limit = Number(/^proxy_read_timeout (\d+)s;$/mu.exec(read('snippets/proxy-api.conf'))?.[1]);
  assert.equal(limit, 30);
  assert.ok(kept > 4, `${kept}`);
  assert.ok(kept + limit <= wait, `${kept} + ${limit} > ${wait}`);
});

// The Web name follows the same rule as the API name above: the service name `web`, or the one name the Web deploy document
// writes while two Web containers run.
test('the Web name is the service name or the one the deploy wrote, and only the container itself can ask for it', () => {
  const directives = (path) =>
    read(path)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  assert.deepEqual(directives('snippets/web-upstream.conf'), [
    'set $web_name web;',
    `include ${WEB_ROUTE_INCLUDE};`,
    'set $web_upstream http://$web_name:3000;',
  ]);
  const files = [
    'conf.d/dormduri.conf',
    ...readdirSync(resolve(ingressRoot, 'snippets')).map((name) => `snippets/${name}`),
  ];
  assert.deepEqual(
    files.filter((path) =>
      directives(path).some((line) =>
        /\bset \$web_(?:name|upstream)\b|\/run\/dormduri-mode\/web|http:\/\/web\b/u.test(line),
      ),
    ),
    ['snippets/web-upstream.conf'],
  );
  assert.match(apex, /^\s*include \/etc\/nginx\/snippets\/web-upstream\.conf;$/mu);
  const rollout = readFileSync(resolve(repoRoot, 'infra/user-host/ssm/rollout.sh'), 'utf8');
  assert.match(rollout, /^web_route_file=\$\{mode_dir\}\/web-upstream\.conf$/mu);
  assert.match(rollout, /printf 'set \$web_name %s;\\n' "\$1"/u);

  const confirm = serverBlocks(conf).find((block) => /listen 127\.0\.0\.1:8083;/u.test(block));
  assert.deepEqual(
    [...confirm.matchAll(/^\s*listen ([^;]+);/gmu)].map((match) => match[1]),
    ['127.0.0.1:8083'],
  );
  assert.deepEqual(
    locations(confirm).map((location) => location.path),
    ['/__ingress/web-upstream', '/'],
  );
  assert.match(
    locations(confirm)[0].body,
    /^\s*include \/etc\/nginx\/snippets\/web-upstream\.conf;\s*default_type text\/plain;\s*return 200 "web-upstream=\$web_name";\s*$/u,
  );
  assert.match(locations(confirm)[1].body, /^\s*return 404;\s*$/u);
  assert.doesNotMatch(confirm, /proxy_pass|proxy-/u);
});

// After a reload the old worker serves the requests and sockets it has. Ending it before the old container stops would cut
// what both deploys wait for; never ending it would leave one worker per deploy while a member keeps a page open.
test('a worker that a reload replaced outlives both switches and still ends', () => {
  const limit = /^worker_shutdown_timeout (\d+)([mh]);$/mu.exec(read('nginx.conf'));
  assert.ok(limit, 'an old worker ends');
  const seconds = Number(limit[1]) * (limit[2] === 'h' ? 3600 : 60);
  for (const path of ['ssm/rollout.sh', 'api/ssm/rollout.sh']) {
    const rollout = readFileSync(resolve(repoRoot, 'infra/user-host', path), 'utf8');
    const wait = Math.max(
      ...[...rollout.matchAll(/^ {2}sleep (\d+)$/gmu)].map((match) => Number(match[1])),
    );
    assert.ok(wait >= 30, path);
    assert.ok(seconds >= 10 * wait, `${path}: ${seconds}s against ${wait}s`);
  }
});
