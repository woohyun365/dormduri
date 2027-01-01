// User host ingress 직접 응답 원본 표(ingress-responses.json)를 읽고, nginx 설정을 그 표의 사실로 읽어 내며, README 표 행을 그린다.
// 대조는 ingress-responses.test.mjs가 한다. node 내장 module만 쓴다.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expectedIngressRoutes } from './web-routes.mjs';

export const INGRESS_RESPONSES_PATH = 'infra/user-host/scripts/ingress-responses.json';
export const INGRESS_DIRECTORY = 'infra/user-host/ingress';
const SNIPPET_PREFIX = '/etc/nginx/snippets/';
// API 배포 document가 container 둘인 동안에만 두는 파일의 glob. `set $api_name <이름>;` 한 줄이라 응답을 만들지 않으므로 펼치지 않는다
// (쓰는 쪽은 infra/user-host/api/ssm/rollout.sh write_route, ingress-config.test.mjs가 이 줄의 자리를 고정한다).
export const API_ROUTE_INCLUDE = '/run/dormduri-mode/api-upstream*.conf';
// Web 배포 document가 같은 방식으로 두는 `set $web_name <이름>;` 한 줄의 glob(쓰는 쪽은 infra/user-host/ssm/rollout.sh write_web_route).
export const WEB_ROUTE_INCLUDE = '/run/dormduri-mode/web-upstream*.conf';
const ROUTE_INCLUDES = [API_ROUTE_INCLUDE, WEB_ROUTE_INCLUDE];

export function loadIngressResponses(repoRoot) {
  return JSON.parse(readFileSync(resolve(repoRoot, INGRESS_RESPONSES_PATH), 'utf8'));
}

// 행 조건의 경로 목록: 문자열 배열이거나 web-routes.mjs expectedIngressRoutes()의 목록 이름. 조각 목록(comingSoon 등)은 `/조각`이다.
export function rowPaths(row, routes) {
  if (!row.paths) return null;
  if (Array.isArray(row.paths)) return row.paths;
  const list = expectedIngressRoutes(routes)[row.paths.webRoutes];
  if (!list) throw new Error(`${row.id}: unknown webRoutes list ${row.paths.webRoutes}`);
  return row.when === 'segment-path' ? list.map((segment) => `/${segment}`) : list;
}

// nginx 설정 문장을 tree로 읽는다. image의 nginx.conf가 include하는 `conf.d/*.conf`를 이름 순서로 모두 읽고, 주석은 지우고
// 따옴표 안 문자는 그대로 둔다. `include /etc/nginx/snippets/*.conf`는 그 자리에 snippet 문장을 펼치고, 배포가 쓰는 이름 파일 둘(ROUTE_INCLUDES) 말고 그 밖의
// include는 대조 밖 문장이 생기므로 거부한다. 노드마다 `key`(server·location 경로와 문장)를 두어 어느 행이 그 문장을 읽었는지 셀 수 있게 한다.
export function readIngressConfig(repoRoot) {
  const directory = resolve(repoRoot, INGRESS_DIRECTORY);
  const read = (relativePath) => readFileSync(resolve(directory, relativePath), 'utf8');
  const expand = (items, file) =>
    items.flatMap((item) => {
      if (item.name === 'include') {
        if (item.args.length === 1 && ROUTE_INCLUDES.includes(item.args[0])) return [];
        if (!item.args[0]?.startsWith(SNIPPET_PREFIX))
          throw new Error(`${file}: include outside ${SNIPPET_PREFIX}: ${item.args.join(' ')}`);
        const snippet = `snippets/${item.args[0].slice(SNIPPET_PREFIX.length)}`;
        return expand(parseNginx(read(snippet)), snippet);
      }
      return [
        { ...item, file, ...(item.children ? { children: expand(item.children, file) } : {}) },
      ];
    });
  const top = readdirSync(resolve(directory, 'conf.d'))
    .filter((name) => name.endsWith('.conf'))
    .sort()
    .flatMap((name) => expand(parseNginx(read(`conf.d/${name}`)), `conf.d/${name}`));
  const nodes = [];
  // server block은 인자가 없으므로 listen·server_name으로 이름을 붙여 block마다 key가 다르게 한다.
  const label = (item) => {
    if (item.name !== 'server') return `${item.name} ${item.args.join(' ')}`.trim();
    const values = (name) =>
      item.children.filter((child) => child.name === name).map((child) => child.args.join(' '));
    return `server(${[...values('listen'), ...values('server_name')].join('; ')})`;
  };
  const walk = (items, chain) => {
    for (const item of items) {
      const key = [...chain, label(item)].join(' > ');
      const node = Object.assign(item, { key });
      nodes.push(node);
      if (item.children) walk(item.children, [...chain, label(item)]);
    }
  };
  walk(top, []);
  return { top, nodes };
}

// nginx 문법의 단어·따옴표 문자열·`;`·`{`·`}`를 읽어 문장과 block으로 묶는다.
export function parseNginx(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === '#') {
      while (index < source.length && source[index] !== '\n') index += 1;
    } else if (/\s/u.test(character)) {
      index += 1;
    } else if ('{};'.includes(character)) {
      tokens.push({ punctuation: character });
      index += 1;
    } else if (character === '"' || character === "'") {
      let end = index + 1;
      while (end < source.length && source[end] !== character) end += source[end] === '\\' ? 2 : 1;
      tokens.push({ word: source.slice(index + 1, end), quoted: true });
      index = end + 1;
    } else {
      let end = index;
      while (end < source.length && !/[\s;{}]/u.test(source[end])) end += 1;
      tokens.push({ word: source.slice(index, end) });
      index = end;
    }
  }
  let position = 0;
  const block = () => {
    const items = [];
    while (position < tokens.length) {
      if (tokens[position].punctuation === '}') {
        position += 1;
        return items;
      }
      const words = [];
      while (position < tokens.length && !tokens[position].punctuation) {
        words.push(tokens[position]);
        position += 1;
      }
      const end = tokens[position];
      position += 1;
      if (!words.length || !end) throw new Error('unexpected nginx token');
      const [name, ...args] = words;
      const item = { name: name.word, args: args.map((arg) => arg.word) };
      if (end.punctuation === '{') item.children = block();
      items.push(item);
    }
    return items;
  };
  return block();
}

// location 하나의 modifier(=, ^~, ~, ~*, 없음)와 경로.
export function locationOf(item) {
  return item.args.length === 2
    ? { modifier: item.args[0], path: item.args[1] }
    : { modifier: '', path: item.args[0] };
}

// nginx의 location 선택: 정확 일치, 가장 긴 접두(그것이 ^~면 끝), 설정 순서의 첫 regex, 가장 긴 접두.
export function matchLocation(locations, uri) {
  const parsed = locations.map((item) => ({ item, ...locationOf(item) }));
  const exact = parsed.find((entry) => entry.modifier === '=' && entry.path === uri);
  if (exact) return exact.item;
  const prefix = parsed
    .filter((entry) => ['', '^~'].includes(entry.modifier) && uri.startsWith(entry.path))
    .sort((left, right) => right.path.length - left.path.length)[0];
  if (prefix?.modifier === '^~') return prefix.item;
  const regex = parsed.find(
    (entry) =>
      ['~', '~*'].includes(entry.modifier) &&
      new RegExp(entry.path, entry.modifier === '~*' ? 'iu' : 'u').test(uri),
  );
  return (regex ?? prefix)?.item ?? null;
}

// nginx `$uri`: query를 떼고 %XX를 한 번 풀고 dot segment와 겹친 slash를 정리한 경로.
export function normalizeUri(rawPath) {
  const [path] = rawPath.split('?');
  const decoded = path.replace(/%([0-9a-fA-F]{2})/gu, (_, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
  const parts = decoded.split('/').slice(1);
  const output = [];
  parts.forEach((part, position) => {
    const last = position === parts.length - 1;
    if (part === '..') {
      output.pop();
      if (last) output.push('');
    } else if (part === '.') {
      if (last) output.push('');
    } else if (part !== '' || last) {
      output.push(part);
    }
  });
  return `/${output.join('/')}`;
}

// README '경로와 응답' 표의 행. 원본 표 행에서만 만든다.
export const LISTENER_LABELS = Object.freeze({
  https: 'HTTPS(8443)',
  http: 'HTTP(8080)',
  private: 'private(8081)',
});

export function screenOf(title) {
  const match = /^돔두리 \| (.+)$/u.exec(title);
  if (!match) throw new Error(`static page title is not in the "돔두리 | <화면>" form: ${title}`);
  return match[1];
}

export function renderReadmeRow(row, { routes, pageTitles }) {
  const paths = rowPaths(row, routes);
  const request = row.request.replace(
    '{paths}',
    (paths ?? []).map((path) => `\`${path}\``).join(', '),
  );
  const retryAfter = row.retryAfter === null ? null : `\`Retry-After: ${row.retryAfter}\``;
  const response = {
    web: () => 'Web으로 전달',
    api: () => 'API로 전달',
    page: () =>
      `${row.status} ${screenOf(pageTitles[row.page])}(\`${row.page}\`${retryAfter ? `, ${retryAfter}` : ''})`,
    json: () => `${row.status} JSON \`${row.body}\`${retryAfter ? `(${retryAfter})` : ''}`,
    redirect: () => `${row.status} → \`${row.location}\``,
    close: () => (row.status === null ? 'TLS handshake 거부' : `연결 끊음(${row.status})`),
    nginx: () => `${row.status} nginx 기본 응답`,
    empty: () => `${row.status} 본문 없음`,
    file: () => `${row.status} ACME webroot 파일`,
  }[row.form];
  if (!response) throw new Error(`${row.id}: unknown form ${row.form}`);
  return [LISTENER_LABELS[row.listener], request, response()];
}
