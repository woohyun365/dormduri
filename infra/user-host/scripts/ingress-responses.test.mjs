// User host ingress 직접 응답 원본 표(ingress-responses.json)와 그 사본·사실의 대조. nginx 설정, infra/user-host/README.md
// '경로와 응답' 표, ingress smoke case(INGRESS_SMOKE_CASES·PUBLIC_API_SMOKE_CASES·PRIVATE_LISTENER_SMOKE_CASES), Web document host smoke 경로
// (infra/user-host/ssm/deploy.sh)가 표 행과 다르면 실패한다. nginx 설정의 location·return·error_page·Retry-After 가운데
// 어느 행도 읽지 않은 것이 있어도 실패한다(표에 없는 직접 응답).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import {
  hasDefaultRoute,
  PAGE_FILES,
  PAGE_TITLES,
  INGRESS_SMOKE_CASES,
  checkResponse,
  loginRedirect,
  PREVIOUS_COMING_SOON_SEGMENTS,
  PRIVATE_LISTENER_SMOKE_CASES,
  PUBLIC_API_SMOKE_CASES,
} from './ingress-smoke.mjs';
import {
  INGRESS_DIRECTORY,
  loadIngressResponses,
  locationOf,
  matchLocation,
  normalizeUri,
  parseNginx,
  readIngressConfig,
  renderReadmeRow,
  rowPaths,
  screenOf,
} from './ingress-responses.mjs';
import {
  OPENED_PAGES,
  parseWebProxyRedirect,
  readWebProxyRedirect,
  readWebRoutes,
  webProxyRedirect,
  WEB_PROXY_FILE,
} from './web-routes.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const table = loadIngressResponses(repoRoot);
const routes = readWebRoutes(repoRoot);
const config = readIngressConfig(repoRoot);
const pageTitles = Object.fromEntries(
  Object.entries(PAGE_FILES).map(([key, file]) => [file, PAGE_TITLES[key]]),
);
const rowById = new Map(table.rows.map((row) => [row.id, row]));

const children = (node, name, first) =>
  (node.children ?? []).filter(
    (child) => child.name === name && (first === undefined || child.args[0] === first),
  );
const only = (list, what) => {
  assert.equal(list.length, 1, `${what}: expected one, found ${list.length}`);
  return list[0];
};
const locations = (server) => children(server, 'location');
const listens = (server) => children(server, 'listen').map((item) => item.args.join(' '));
const serverNames = (server) => children(server, 'server_name')[0]?.args ?? [];
const servers = config.top.filter((item) => item.name === 'server');
const server = (listen, name) =>
  only(
    servers.filter(
      (item) =>
        listens(item).includes(listen) && (name === undefined || serverNames(item).includes(name)),
    ),
    `server ${listen} ${name ?? ''}`,
  );
const apex = server('8443 ssl', table.host);
const www = server('8443 ssl', `www.${table.host}`);
const http = server('8080', table.host);
const httpsDefault = server('8443 ssl default_server');
const httpDefault = server('8080 default_server');
const privateListener = server('8081');
const confirmListeners = [server('127.0.0.1:8082'), server('127.0.0.1:8083')];
// `if ($uri ~ <regex>)`의 regex. 따옴표 없는 regex에는 닫는 괄호가 붙어 읽힌다.
const ifRegex = (node) =>
  new RegExp(
    node.args
      .slice(2)
      .join(' ')
      .replace(/\s*\)$/u, ''),
    'u',
  );
const errorPage = (node) => {
  const target = node.args.at(-1);
  const assigned = node.args.find((arg) => arg.startsWith('='));
  const codes = node.args.filter((arg) => /^\d{3}$/u.test(arg)).map(Number);
  return { codes, target, status: assigned && assigned !== '=' ? Number(assigned.slice(1)) : null };
};
// `^/(?:a|b)(?:/|$)`·`^/a(?:/|$)` 형식의 조각 목록.
const segmentsOfPattern = (path) => {
  const match = /^\^\/(?:\(\?:([a-z|-]+)\)|([a-z-]+))\(\?:\/\|\$\)$/u.exec(path);
  assert.ok(match, `unexpected segment location ${path}`);
  return (match[1] ?? match[2]).split('|').sort();
};
const segmentsOf = (location) => segmentsOfPattern(locationOf(location).path);
// nginx 크기 값(`1m`)의 byte 수.
const bytesOf = (value) => {
  const match = /^(\d+)([km]?)$/u.exec(value);
  assert.ok(match, `unexpected size ${value}`);
  return Number(match[1]) * { '': 1, k: 1024, m: 1024 * 1024 }[match[2]];
};

// nginx 설정에서 행마다 사실을 읽는다. used는 읽은 문장, owners는 location을 그 location이 고른 요청의 행으로 잇는다.
function observeConfig() {
  const used = new Set();
  const owners = new Map();
  const use = (...nodes) => {
    for (const node of nodes) {
      assert.ok(node, 'missing nginx node');
      used.add(node.key);
    }
  };
  const own = (location, id) => {
    use(location);
    if (!owners.has(location.key)) owners.set(location.key, id);
  };
  const retryAfterMap = only(
    config.top.filter(
      (item) => item.name === 'map' && item.args[1] === '$dormduri_unavailable_retry_after',
    ),
    'Retry-After map',
  );
  const pageFacts = (target, status) => {
    const location = only(
      locations(apex).filter((item) => {
        const { modifier, path } = locationOf(item);
        return modifier === '=' && path === target;
      }),
      target,
    );
    use(location);
    let retryAfter = null;
    for (const header of children(location, 'add_header', 'Retry-After')) {
      use(header);
      const value = header.args[1];
      if (value === '$dormduri_unavailable_retry_after') {
        const entry =
          retryAfterMap.children.find((item) => item.name === String(status)) ??
          retryAfterMap.children.find((item) => item.name === 'default');
        retryAfter = entry.args[0] === '' ? null : entry.args[0];
      } else {
        assert.doesNotMatch(value, /^\$/u, `${target}: unknown Retry-After variable`);
        retryAfter = value;
      }
    }
    assert.match(target, /^\/__pages\/[a-z-]+\.html$/u);
    return { page: target.slice('/__pages/'.length), retryAfter };
  };
  // nginx가 BFF 요청에 대신 답하는 JSON location(`/__pages/bff-*`)의 status·본문·Retry-After.
  const jsonFacts = (target) => {
    assert.match(target, /^\/__pages\/bff-[a-z-]+$/u);
    const location = only(
      locations(apex).filter((item) => {
        const { modifier, path } = locationOf(item);
        return modifier === '=' && path === target;
      }),
      target,
    );
    only(children(location, 'internal'), `${target} internal`);
    const returns = only(children(location, 'return'), `${target} return`);
    const headers = children(location, 'add_header', 'Retry-After');
    use(location, returns, ...headers);
    return {
      status: Number(returns.args[0]),
      form: 'json',
      body: returns.args[1],
      retryAfter: headers[0]?.args[1] ?? null,
    };
  };
  const facts = new Map();
  const set = (id, value) => {
    assert.ok(!facts.has(id), id);
    facts.set(id, { retryAfter: null, ...value });
  };

  // 공개 host의 전달 location은 가는 곳으로 나눈다: Web(허용 목록)과 API(실시간 socket 하나). 모르는 upstream은 실패다.
  const passing = locations(apex).filter((item) => children(item, 'proxy_pass').length);
  const upstreamOf = (item) => {
    const target = only(children(item, 'proxy_pass'), `${locationOf(item).path} proxy_pass`)
      .args[0];
    const match = /^\$(web|api)_upstream(?=[/$])/u.exec(target);
    assert.ok(match, `${locationOf(item).path}: unknown upstream ${target}`);
    return match[1];
  };
  const proxied = passing.filter((item) => upstreamOf(item) === 'web');
  const socket = only(
    passing.filter((item) => upstreamOf(item) === 'api'),
    'public location that reaches the API',
  );
  assert.equal(locationOf(socket).modifier, '=');
  own(socket, 'socket-api');
  use(...children(socket, 'proxy_pass'));
  set('socket-api', { paths: [locationOf(socket).path], status: null, form: 'api' });
  const socketError = only(children(socket, 'error_page'), 'socket error_page');
  const socketDown = errorPage(socketError);
  assert.deepEqual(socketDown.codes, [502, 504]);
  const socketAnswer = only(
    locations(apex).filter((item) => locationOf(item).path === socketDown.target),
    socketDown.target,
  );
  const socketReturn = only(children(socketAnswer, 'return'), 'socket unavailable return');
  use(socketError, socketReturn);
  own(socketAnswer, 'socket-api-down');
  set('socket-api-down', {
    status: Number(socketReturn.args[0]),
    form: 'json',
    body: socketReturn.args[1],
    retryAfter: children(socketAnswer, 'add_header', 'Retry-After')[0]?.args[1] ?? null,
  });
  // 저장하는 화면의 주소에서 저장한 답을 쓰지 않는 요청은 같은 주소의 둘째 location으로 간다(reuse-page.conf). 그 location은 화면 하나의 주소를
  // 더하지 않고 나머지 답(한도, Web 무응답, 경로 guard)이 다른 화면과 같아야 하므로, 주소 목록에서만 빼고 아래 대조에는 함께 넣는다.
  const isNamed = (item) => locationOf(item).path.startsWith('@');
  const drawn = only(
    proxied.filter(isNamed),
    'location for requests a stored page does not answer',
  );
  own(drawn, 'web-exact');
  use(...children(drawn, 'proxy_pass'));
  const leaving = proxied.filter((item) =>
    children(item, 'error_page').some((node) => errorPage(node).target.startsWith('@')),
  );
  assert.deepEqual(leaving.map((item) => locationOf(item).path).sort(), [
    '/',
    '/privacy',
    '/terms',
  ]);
  for (const item of leaving) {
    const leave = only(
      children(item, 'error_page').filter((node) => errorPage(node).target.startsWith('@')),
      'error_page to the second location',
    );
    const when = only(children(item, 'if', '($dormduri_store_skip)'), 'store skip');
    const back = only(children(when, 'return'), 'store skip return');
    assert.equal(errorPage(leave).target, locationOf(drawn).path);
    assert.deepEqual(errorPage(leave).codes, [Number(back.args[0])]);
    // 둘째 location에서도 429·503 안내 화면이 나가게 한다.
    assert.deepEqual(only(children(item, 'recursive_error_pages'), 'recursive').args, ['on']);
    use(leave, back);
  }
  for (const [id, modifier] of [
    ['web-exact', '='],
    ['web-prefix', '^~'],
  ]) {
    const selected = proxied.filter((item) => locationOf(item).modifier === modifier);
    for (const item of selected) {
      own(item, id);
      use(...children(item, 'proxy_pass'));
    }
    set(id, {
      paths: selected.map((item) => locationOf(item).path).sort(),
      status: null,
      form: 'web',
    });
  }
  // 허용 목록 location은 BFF(`/api/**`)와 그 밖(화면·정적 파일)으로 나뉜다. proxy-web.conf와 proxy-bff.conf가 location마다 펼치는
  // Web 무응답·nginx 자체 500의 답을 묶음마다 읽으므로, 다른 묶음의 답을 쓰는 location이 하나라도 있으면 실패한다.
  const bff = proxied.filter((item) => locationOf(item).path.startsWith('/api/'));
  const pages = proxied.filter((item) => !bff.includes(item));
  const mapped = (group, code) => {
    const found = group.map((item) =>
      only(
        children(item, 'error_page').filter((node) => errorPage(node).codes.includes(code)),
        `${locationOf(item).path} error_page ${code}`,
      ),
    );
    use(...found);
    assert.equal(
      new Set(found.map((item) => item.args.join(' '))).size,
      1,
      `one answer to ${code}`,
    );
    return errorPage(found[0]);
  };
  const down = mapped(pages, 502);
  assert.deepEqual(down.codes, [502, 504]);
  set('web-down', { status: down.status, form: 'page', ...pageFacts(down.target, down.status) });
  const bffDown = mapped(bff, 502);
  assert.deepEqual(bffDown.codes, [502, 504]);
  set('bff-web-down', jsonFacts(bffDown.target));
  assert.equal(facts.get('bff-web-down').status, bffDown.status);
  // `error_page <code> <uri>`는 원래 status로 답하므로 JSON location의 return도 같은 status여야 한다.
  for (const [id, code] of [
    ['bff-nginx-error', 500],
    ['bff-encoded-path', 400],
    ['bff-too-large', 413],
  ]) {
    const answer = mapped(bff, code);
    assert.deepEqual([answer.codes, answer.status], [[code], null], id);
    set(id, jsonFacts(answer.target));
    assert.equal(facts.get(id).status, code, id);
  }
  for (const item of pages)
    for (const node of children(item, 'error_page'))
      assert.doesNotMatch(errorPage(node).target, /\/bff-/u, `${locationOf(item).path} is no BFF`);

  const nginxError = [
    ...children(apex, 'error_page').filter((item) => errorPage(item).codes.includes(500)),
    ...pages.flatMap((item) =>
      children(item, 'error_page').filter((node) => errorPage(node).codes.includes(500)),
    ),
  ];
  assert.equal(
    nginxError.length,
    pages.length + 1,
    'the server and every allow-list location outside the BFF map 500',
  );
  use(...nginxError);
  assert.equal(new Set(nginxError.map((item) => errorPage(item).target)).size, 1);
  const ownError = errorPage(nginxError[0]);
  set('nginx-error', {
    status: 500,
    form: 'page',
    ...pageFacts(ownError.target, 500),
  });

  // limit-rendered.conf가 렌더 경로 location마다 펼치는 요청 한도와 그 화면. 한도가 있는 location이 행의 경로다.
  const limited = proxied.filter((item) => children(item, 'limit_req').length);
  if (limited.length) {
    const limitPages = limited.map((item) =>
      only(
        children(item, 'error_page').filter((node) => errorPage(node).codes.includes(429)),
        `${locationOf(item).path} 429 error_page`,
      ),
    );
    use(...limitPages);
    assert.equal(new Set(limitPages.map((item) => item.args.join(' '))).size, 1);
    const limitStatuses = limited.flatMap((item) => [
      only(children(item, 'limit_req_status'), `${locationOf(item).path} limit_req_status`),
      only(children(item, 'limit_conn_status'), `${locationOf(item).path} limit_conn_status`),
    ]);
    use(...limitStatuses, ...limited.flatMap((item) => children(item, 'limit_conn')));
    assert.equal(new Set(limitStatuses.map((item) => item.args[0])).size, 1);
    const limitStatus = Number(limitStatuses[0].args[0]);
    const limitPage = errorPage(limitPages[0]);
    assert.deepEqual(limitPage.codes, [limitStatus]);
    set('rate-limited', {
      paths: limited
        .filter((item) => !isNamed(item))
        .map((item) => locationOf(item).path)
        .sort(),
      status: limitStatus,
      form: 'page',
      ...pageFacts(limitPage.target, limitStatus),
    });
  }
  const limitedKeys = new Set(limited.map((item) => item.key));

  const guards = proxied.flatMap((item) => children(item, 'if', '($uri'));
  assert.equal(
    proxied.flatMap((item) => children(item, 'if')).length,
    guards.length + leaving.length,
    'no other condition in an allow-list location',
  );
  assert.equal(guards.length, proxied.length, 'every allow-list location guards the decoded path');
  assert.equal(new Set(guards.map((item) => item.args.join(' '))).size, 1);
  const guardReturns = guards.map((item) => only(children(item, 'return'), 'guard return'));
  use(...guardReturns);
  set('encoded-path', { status: Number(guardReturns[0].args[0]), form: 'nginx' });
  const encodedGuard = ifRegex(guards[0]);

  const regexLocations = locations(apex).filter((item) =>
    ['~', '~*'].includes(locationOf(item).modifier),
  );
  for (const item of regexLocations) {
    const returns = only(children(item, 'return'), `${locationOf(item).path} return`);
    const status = Number(returns.args[0]);
    const pages = children(item, 'error_page');
    use(returns, ...pages);
    const paths = segmentsOf(item).map((segment) => `/${segment}`);
    if (pages.length) {
      own(item, 'coming-soon');
      const page = errorPage(only(pages, 'coming-soon error_page'));
      assert.deepEqual(page.codes, [status]);
      set('coming-soon', { paths, status, form: 'page', ...pageFacts(page.target, status) });
    } else {
      own(item, 'api-coming-soon');
      const headers = children(item, 'add_header', 'Retry-After');
      use(...headers);
      set('api-coming-soon', {
        paths,
        status,
        form: 'json',
        body: returns.args[1],
        retryAfter: headers[0]?.args[1] ?? null,
      });
    }
  }

  // 바깥에서 닿으면서 직접 return하는 정확 location은 끝 slash 없는 socket 경로뿐이고, 답은 없는 경로와 같다(없으면 nginx가 301을 낸다).
  // 다른 정확 location은 Web이나 API로 가거나 internal(BFF JSON 답)이다.
  const slashless = only(
    locations(apex).filter(
      (item) =>
        locationOf(item).modifier === '=' &&
        children(item, 'return').length &&
        !children(item, 'internal').length,
    ),
    'exact location that answers itself',
  );
  assert.equal(`${locationOf(slashless).path}/`, locationOf(socket).path);
  const slashlessReturn = only(children(slashless, 'return'), 'slashless socket return');
  own(slashless, 'not-found');
  use(slashlessReturn);

  const fallback = only(
    locations(apex).filter((item) => {
      const { modifier, path } = locationOf(item);
      return modifier === '' && path === '/';
    }),
    'apex fallback',
  );
  own(fallback, 'not-found');
  const notFoundReturn = only(children(fallback, 'return'), 'fallback return');
  const notFoundStatus = Number(notFoundReturn.args[0]);
  assert.deepEqual(slashlessReturn.args, notFoundReturn.args);
  assert.deepEqual(children(slashless, 'error_page'), []);
  const notFoundPage = only(
    children(apex, 'error_page').filter((item) => errorPage(item).codes.includes(notFoundStatus)),
    'not-found error_page',
  );
  use(notFoundReturn, notFoundPage);
  // 정적 화면 location은 internal이라 바깥 요청은 그 404로 끝난다.
  for (const item of locations(apex).filter((location) => children(location, 'internal').length))
    own(item, 'not-found');
  set('not-found', {
    status: notFoundStatus,
    form: 'page',
    ...pageFacts(errorPage(notFoundPage).target, notFoundStatus),
  });

  const maintenanceGate = only(
    children(apex, 'if').filter((item) => item.args[0] === '($dormduri_maintenance)'),
    'maintenance gate',
  );
  const maintenanceReturn = only(children(maintenanceGate, 'return'), 'maintenance return');
  const maintenanceStatus = Number(maintenanceReturn.args[0]);
  const maintenancePage = only(
    children(apex, 'error_page').filter((item) =>
      errorPage(item).codes.includes(maintenanceStatus),
    ),
    'maintenance error_page',
  );
  use(maintenanceReturn, maintenancePage);
  // 점검의 답은 요청 경로로 고른다: `/api/**`는 JSON, 그 밖은 '점검 중' 화면.
  const maintenanceAnswer = errorPage(maintenancePage).target;
  const answers = only(
    config.top.filter((item) => item.name === 'map' && item.args[1] === maintenanceAnswer),
    'maintenance answer map',
  );
  assert.equal(answers.args[0], '$uri');
  const byPattern = only(
    answers.children.filter((item) => item.name !== 'default'),
    'maintenance answer pattern',
  );
  assert.match(byPattern.name, /^~\^/u);
  set('maintenance', {
    status: maintenanceStatus,
    form: 'page',
    ...pageFacts(
      only(
        answers.children.filter((item) => item.name === 'default'),
        'maintenance default',
      ).args[0],
      maintenanceStatus,
    ),
  });
  set('bff-maintenance', {
    paths: segmentsOfPattern(byPattern.name.slice(1)).map((segment) => `/${segment}`),
    ...jsonFacts(byPattern.args[0]),
  });
  assert.equal(facts.get('bff-maintenance').status, maintenanceStatus);
  const maintenanceJson = new RegExp(byPattern.name.slice(1), 'u');
  const maintenanceSkip = ifRegex(
    only(
      children(apex, 'if').filter((item) => item.args[0] === '($uri'),
      'maintenance internal skip',
    ),
  );

  const wwwReturn = only(children(www, 'return'), 'www return');
  use(wwwReturn);
  set('www-redirect', {
    host: only(serverNames(www), 'www server_name'),
    status: Number(wwwReturn.args[0]),
    form: 'redirect',
    location: wwwReturn.args[1],
  });
  use(only(children(httpsDefault, 'ssl_reject_handshake', 'on'), 'TLS default server'));
  set('https-unknown-host', { status: null, form: 'close' });

  const acme = only(
    locations(http).filter((item) => locationOf(item).modifier === '^~'),
    'ACME location',
  );
  own(acme, 'acme');
  use(only(children(acme, 'try_files'), 'ACME try_files'));
  set('acme', { paths: [locationOf(acme).path], status: 200, form: 'file' });
  const httpFallback = only(
    locations(http).filter((item) => locationOf(item).path === '/'),
    'HTTP fallback',
  );
  own(httpFallback, 'http-redirect');
  const httpReturn = only(children(httpFallback, 'return'), 'HTTP return');
  use(httpReturn);
  set('http-redirect', {
    status: Number(httpReturn.args[0]),
    form: 'redirect',
    location: httpReturn.args[1],
  });
  const httpDefaultReturn = only(children(httpDefault, 'return'), 'HTTP default return');
  use(httpDefaultReturn);
  set('http-unknown-host', { status: Number(httpDefaultReturn.args[0]), form: 'close' });

  use(only(children(privateListener, 'deny', 'all'), 'private deny'));
  use(...children(privateListener, 'allow'));
  set('private-peer', { status: 403, form: 'nginx' });
  for (const item of locations(privateListener)) {
    const { modifier, path } = locationOf(item);
    if (modifier === '=') {
      own(item, 'private-health');
      const returns = only(children(item, 'return'), 'health return');
      use(returns);
      set('private-health', { paths: [path], status: Number(returns.args[0]), form: 'empty' });
    } else if (modifier === '~*') {
      own(item, 'private-internal');
      const returns = only(children(item, 'return'), 'internal return');
      use(returns);
      set('private-internal', {
        paths: segmentsOf(item).map((segment) => `/${segment}`),
        caseInsensitive: true,
        status: Number(returns.args[0]),
        form: 'json',
        body: returns.args[1],
      });
    } else if (path === '/') {
      own(item, 'private-api');
      use(only(children(item, 'proxy_pass'), 'private proxy_pass'));
      const unavailable = errorPage(only(children(item, 'error_page'), 'private error_page'));
      assert.deepEqual(unavailable.codes, [502, 503, 504]);
      use(children(item, 'error_page')[0]);
      set('private-api', { status: null, form: 'api' });
      const named = only(
        locations(privateListener).filter(
          (location) => locationOf(location).path === unavailable.target,
        ),
        unavailable.target,
      );
      own(named, 'private-api-down');
      const returns = only(children(named, 'return'), 'API unavailable return');
      use(returns);
      set('private-api-down', {
        status: Number(returns.args[0]),
        form: 'json',
        body: returns.args[1],
        retryAfter: children(named, 'add_header', 'Retry-After')[0]?.args[1] ?? null,
      });
    } else {
      assert.equal(path, '@api_unavailable', `unexpected private location ${path}`);
    }
  }
  // The confirm listeners answer only a command inside the ingress container (loopback), so they are no row of this table.
  // ingress-config.test.mjs fixes the two locations of each.
  for (const item of confirmListeners.flatMap((listener) => locations(listener)))
    use(item, only(children(item, 'return'), 'confirm return'));
  return {
    facts,
    used,
    owners,
    encodedGuard,
    maintenanceSkip,
    maintenanceJson,
    limitedKeys,
    bffKeys: new Set(bff.map((item) => item.key)),
    bodyLimit: bytesOf(only(children(apex, 'client_max_body_size'), 'body limit').args[0]),
  };
}

const observed = observeConfig();

// 원본 표 행을 nginx에서 읽는 사실의 모양으로 바꾼다.
function rowFacts(row) {
  const paths = rowPaths(row, routes);
  return {
    ...(row.host ? { host: row.host } : {}),
    ...(paths ? { paths: [...paths].sort() } : {}),
    ...(row.caseInsensitive ? { caseInsensitive: true } : {}),
    status: row.status,
    form: row.form,
    ...(row.page ? { page: row.page } : {}),
    ...(row.body !== undefined ? { body: row.body } : {}),
    ...(row.location ? { location: row.location } : {}),
    retryAfter: row.retryAfter,
  };
}

function classifyPublic(testCase) {
  const scheme = testCase.scheme ?? 'https';
  const host = testCase.host ?? table.host;
  if (scheme === 'http') {
    if (!serverNames(http).includes(host)) return 'http-unknown-host';
    return observed.owners.get(matchLocation(locations(http), normalizeUri(testCase.path)).key);
  }
  if (serverNames(www).includes(host)) return 'www-redirect';
  if (!serverNames(apex).includes(host)) return 'https-unknown-host';
  const uri = normalizeUri(testCase.path);
  if (testCase.mode === 'maintenance' && !observed.maintenanceSkip.test(uri))
    return observed.maintenanceJson.test(uri) ? 'bff-maintenance' : 'maintenance';
  const location = matchLocation(locations(apex), uri);
  const row = observed.owners.get(location.key);
  if (row === 'web-exact' || row === 'web-prefix') {
    const bff = observed.bffKeys.has(location.key);
    // 본문 상한은 location을 고르면서 본다. 화면 경로의 상한 초과는 표에 행이 없는 nginx 기본 응답이라 smoke case를 두지 않는다.
    if ((testCase.contentLength ?? 0) > observed.bodyLimit) return bff ? 'bff-too-large' : null;
    // 부호화 경로 guard(rewrite 단계)가 요청 한도(preaccess 단계)보다 먼저 끝낸다.
    if (observed.encodedGuard.test(uri)) return bff ? 'bff-encoded-path' : 'encoded-path';
    if (testCase.burst && observed.limitedKeys.has(location.key)) return 'rate-limited';
    if (testCase.mode === 'web-down') return bff ? 'bff-web-down' : 'web-down';
  }
  // 실시간 socket: API stub이 떠 있을 때(PUBLIC_API_SMOKE_CASES) 말고는 smoke에 API가 없다.
  if (row === 'socket-api' && testCase.api !== 'stub') return 'socket-api-down';
  return row;
}

function classifyPrivate(testCase) {
  if (testCase.from !== 'web') return 'private-peer';
  const row = observed.owners.get(
    matchLocation(locations(privateListener), normalizeUri(testCase.path)).key,
  );
  return row === 'private-api' && testCase.api !== 'stub' ? 'private-api-down' : row;
}

function publicCaseProblems(testCase, row) {
  const { expect } = testCase;
  const same = (label, actual, wanted) =>
    actual === wanted ? [] : [`${label} ${JSON.stringify(actual)} != ${JSON.stringify(wanted)}`];
  if (expect.closed) return same('form', row.form, 'close');
  if (expect.web) return same('form', row.form, 'web');
  if (expect.api) return same('form', row.form, 'api');
  // Web Proxy의 로그인 redirect: ingress는 Web으로 보내고(행 form web) 307은 Web이 낸다. 그 값은 아래 Web Proxy test가 본다.
  if (expect.webRedirect) return same('form', row.form, 'web');
  if (expect.staticPage)
    return [
      ...same('form', row.form, 'page'),
      ...same('status', expect.status, row.status),
      ...same('title', expect.title, pageTitles[row.page]),
      ...same('Retry-After', expect.retryAfter, row.retryAfter),
    ];
  if (expect.json !== undefined)
    return [
      ...same('form', row.form, 'json'),
      ...same('status', expect.status, row.status),
      ...same('body', expect.json, row.body),
      ...same('Retry-After', expect.retryAfter, row.retryAfter),
    ];
  if (expect.location !== undefined)
    return [
      ...same('form', row.form, 'redirect'),
      ...same('status', expect.status, row.status),
      ...same('location', expect.location, row.location?.replace('$request_uri', testCase.path)),
    ];
  if (expect.body !== undefined)
    return [...same('form', row.form, 'file'), ...same('status', expect.status, row.status)];
  if (expect.notWeb)
    return [...same('form', row.form, 'nginx'), ...same('status', expect.status, row.status)];
  return ['unknown expectation shape'];
}

function privateCaseProblems(testCase, row) {
  const { expect } = testCase;
  const problems = [];
  if (expect.api) {
    if (row.form !== 'api') problems.push(`form ${row.form} != api`);
    return problems;
  }
  if (expect.status !== row.status) problems.push(`status ${expect.status} != ${row.status}`);
  if (expect.json !== undefined) {
    if (row.form !== 'json') problems.push(`form ${row.form} != json`);
    if (expect.json !== row.body) problems.push(`body ${expect.json} != ${row.body}`);
  } else if (!['nginx', 'empty'].includes(row.form)) {
    problems.push(`form ${row.form} has a body the case does not expect`);
  }
  return problems;
}

test('the table rows are unique and use the known listeners, conditions and forms', () => {
  assert.equal(rowById.size, table.rows.length);
  for (const row of table.rows) {
    assert.ok(['https', 'http', 'private'].includes(row.listener), row.id);
    assert.ok(
      [
        'exact-path',
        'prefix-path',
        'segment-path',
        'other-path',
        'any-path',
        'web-no-response',
        'nginx-error',
        'maintenance-flag',
        'encoded-path',
        'unknown-host',
        'api-no-response',
        'peer-not-allowed',
        'rate-limited',
        'body-too-large',
      ].includes(row.when),
      row.id,
    );
    assert.ok(
      ['web', 'api', 'page', 'json', 'redirect', 'close', 'nginx', 'empty', 'file'].includes(
        row.form,
      ),
      row.id,
    );
    assert.equal(Boolean(row.page), row.form === 'page', `${row.id}: page goes with form page`);
    assert.equal(
      row.body !== undefined,
      row.form === 'json',
      `${row.id}: body goes with form json`,
    );
    assert.ok(row.retryAfter === null || /^\d+$/u.test(row.retryAfter), row.id);
    if (row.page) assert.ok(pageTitles[row.page], `${row.id}: ${row.page} is a static page file`);
  }
});

test('nginx answers every table row the way the row says', () => {
  for (const row of table.rows) assert.deepEqual(observed.facts.get(row.id), rowFacts(row), row.id);
  assert.deepEqual([...observed.facts.keys()].sort(), [...rowById.keys()].sort());
});

test('every location, return, error_page, Retry-After and access rule in the ingress config is a table row', () => {
  const directives = new Set([
    'location',
    'return',
    'error_page',
    'ssl_reject_handshake',
    'allow',
    'deny',
    'proxy_pass',
    'try_files',
  ]);
  const relevant = config.nodes.filter(
    (node) =>
      directives.has(node.name) || (node.name === 'add_header' && node.args[0] === 'Retry-After'),
  );
  assert.ok(relevant.length > 20, 'the config parser found the ingress directives');
  assert.deepEqual(
    relevant
      .filter((node) => !observed.used.has(node.key))
      .map((node) => `${node.file}: ${node.key}`),
    [],
  );
});

test('the image nginx.conf loads conf.d and answers nothing itself', () => {
  const items = parseNginx(
    readFileSync(resolve(repoRoot, INGRESS_DIRECTORY, 'nginx.conf'), 'utf8'),
  );
  const names = [];
  const includes = [];
  const walk = (list) => {
    for (const item of list) {
      names.push(item.name);
      if (item.name === 'include') includes.push(item.args.join(' '));
      if (item.children) walk(item.children);
    }
  };
  walk(items);
  // readIngressConfig는 conf.d/*.conf만 읽으므로, 응답을 만드는 문장은 nginx.conf에 없어야 한다.
  assert.deepEqual(
    names.filter((name) => ['server', 'location', 'return', 'error_page'].includes(name)),
    [],
  );
  assert.deepEqual(includes, ['/etc/nginx/mime.types', '/etc/nginx/conf.d/*.conf']);
});

test('the common headers rule is what the public servers add and the private listener adds none', () => {
  const headerLines = (node) =>
    children(node, 'add_header')
      .map((item) => `${item.args[0]}: ${item.args[1]}`)
      .sort();
  const all = [...table.headers.public, ...table.headers.https].sort();
  assert.deepEqual(headerLines(apex), all);
  assert.deepEqual(headerLines(www), all);
  assert.deepEqual(headerLines(http), [...table.headers.public].sort());
  const privateHeaders = [];
  const walk = (node) => {
    for (const item of node.children ?? []) {
      if (item.name === 'add_header') privateHeaders.push(item.args[0]);
      walk(item);
    }
  };
  walk(privateListener);
  assert.deepEqual(privateHeaders, []);
});

test('every smoke case expects what its table row says and every row except the declared ones has a case', () => {
  const covered = new Set();
  const problems = [];
  for (const testCase of [...INGRESS_SMOKE_CASES, ...PUBLIC_API_SMOKE_CASES]) {
    const id = classifyPublic(testCase);
    const row = rowById.get(id);
    if (!row) {
      problems.push(`${testCase.mode} ${testCase.path}: no table row (${id})`);
      continue;
    }
    covered.add(id);
    for (const problem of publicCaseProblems(testCase, row))
      problems.push(
        `${testCase.mode} ${testCase.scheme ?? 'https'} ${testCase.host ?? ''}${testCase.path} → ${id}: ${problem}`,
      );
  }
  for (const testCase of PRIVATE_LISTENER_SMOKE_CASES) {
    const id = classifyPrivate(testCase);
    const row = rowById.get(id);
    if (!row || row.listener !== 'private') {
      problems.push(`private ${testCase.from} ${testCase.path}: no private row (${id})`);
      continue;
    }
    covered.add(id);
    for (const problem of privateCaseProblems(testCase, row))
      problems.push(
        `private ${testCase.from} ${testCase.path} (API ${testCase.api}) → ${id}: ${problem}`,
      );
  }
  // previousExpect: what the previous ingress pair answered in a segment it closed as coming-soon and this ingress opens
  // (PREVIOUS_COMING_SOON_SEGMENTS), the coming-soon page row. Every public serving case in those segments that this
  // ingress does not answer with that page carries it, so the external smoke passes on either pair (API CD before Web
  // CD, a Web rollback), and each segment holds a screen this ingress opens. In maintenance the previous ingress gave the
  // BFF the maintenance page this one keeps for the screens, so those cases carry that page. No other case carries one.
  const previousSegment = (testCase) =>
    PREVIOUS_COMING_SOON_SEGMENTS.includes(normalizeUri(testCase.path).split('/')[1]);
  for (const segment of PREVIOUS_COMING_SOON_SEGMENTS) {
    const opened = INGRESS_SMOKE_CASES.some(
      (testCase) =>
        testCase.mode === 'serving' &&
        normalizeUri(testCase.path).split('/')[1] === segment &&
        rowById.get(classifyPublic(testCase))?.form === 'web',
    );
    if (!opened) problems.push(`previous segment ${segment}: this ingress opens no screen in it`);
  }
  for (const testCase of INGRESS_SMOKE_CASES) {
    const id = classifyPublic(testCase);
    const previousRow = id === 'bff-maintenance' ? 'maintenance' : 'coming-soon';
    const wanted =
      id === 'bff-maintenance' ||
      (testCase.mode === 'serving' &&
        (testCase.scheme ?? 'https') === 'https' &&
        (testCase.host ?? table.host) === table.host &&
        previousSegment(testCase) &&
        id !== 'coming-soon');
    if (wanted && !testCase.previousExpect)
      problems.push(
        `${testCase.path}: no previousExpect where the previous pair answered differently (${id})`,
      );
    if (!wanted && testCase.previousExpect)
      problems.push(
        `${testCase.path}: previousExpect where the previous pair answered the same (${id})`,
      );
    if (!testCase.previousExpect) continue;
    for (const problem of publicCaseProblems(
      { ...testCase, expect: testCase.previousExpect },
      rowById.get(previousRow),
    ))
      problems.push(`previous ${testCase.path} → ${previousRow}: ${problem}`);
  }
  assert.deepEqual(problems, []);
  const declared = table.rows.filter((row) => row.noSmoke).map((row) => row.id);
  // nginx 자체 500만 smoke로 만들 수 없다(Owner S5a-Q2). 화면과 BFF의 답이 달라 행이 둘이다. 다른 행을 예외로 더하면 여기서 멈춘다.
  assert.deepEqual(declared, ['nginx-error', 'bff-nginx-error']);
  assert.deepEqual(
    table.rows.filter((row) => !row.noSmoke && !covered.has(row.id)).map((row) => row.id),
    [],
    'every row has a smoke case',
  );
  assert.deepEqual(
    declared.filter((id) => covered.has(id)),
    [],
    'a row declared without smoke has no case',
  );
});

// previousNotFound: a path the previous ingress did not have: the four safety pages (Owner RP8W-Q3) and the email finding
// page (Owner K3-Q9) this one opens. The external smoke runs after an API deploy, before the ingress of
// the same release, and after a Web rollback, so on those paths alone it takes the not-found page of the table too.
// Everything else about the response, and every other path, stays strict.
test('only the four safety pages and the email finding page are marked as absent from the previous ingress, and only the external smoke takes their not-found page', () => {
  const marked = INGRESS_SMOKE_CASES.filter((testCase) => testCase.previousNotFound);
  assert.deepEqual(
    marked.map((testCase) => [testCase.mode, normalizeUri(testCase.path), testCase.previousExpect]),
    [
      ['serving', '/account/blocks', undefined],
      ['serving', '/account/records', undefined],
      ['serving', '/account/records/measures', undefined],
      ['serving', '/account/records/reports', undefined],
      ['serving', '/find-email', undefined],
    ],
  );
  for (const testCase of marked) assert.equal(classifyPublic(testCase), 'web-exact', testCase.path);

  const common = {
    'x-robots-tag': 'noindex',
    'strict-transport-security': 'max-age=604800',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  };
  const row = rowById.get('not-found');
  const notFound = {
    status: row.status,
    title: pageTitles[row.page],
    body: '<!doctype html>',
    headers: {
      ...common,
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      'content-type': 'text/html; charset=utf-8',
    },
  };
  const external = { previousTitleForm: true };
  for (const testCase of marked) {
    assert.deepEqual(checkResponse(testCase, notFound, external), [], testCase.path);
    // The local smoke runs this ingress, so it never takes the page.
    assert.notDeepEqual(checkResponse(testCase, notFound), [], testCase.path);
    assert.notDeepEqual(
      checkResponse(testCase, { ...notFound, status: 200 }, external),
      [],
      `${testCase.path}: the not-found page has to be the not-found answer`,
    );
    assert.notDeepEqual(
      checkResponse({ ...testCase, previousNotFound: undefined }, notFound, external),
      [],
      `${testCase.path}: the mark is what lets the not-found page pass`,
    );
  }
});

test('the Web document host smoke paths expect what their table rows say', () => {
  const script = readFileSync(resolve(repoRoot, 'infra/user-host/ssm/deploy.sh'), 'utf8');
  const body = (name) => {
    const match = new RegExp(`^${name}\\(\\) \\{\\n([\\s\\S]*?)\\n\\}`, 'mu').exec(script);
    assert.ok(match, name);
    return match[1];
  };
  const problems = [];
  // 경로·상태가 글자로 적힌 page_ok 호출만 대조할 수 있으므로, 두 함수는 그 호출을 `&&`로 이은 것뿐이어야 한다(다른 helper나
  // 변수 경로가 들어오면 실패).
  const literalCall = /page_ok (\/\S*) (\d{3})(?: '([^']*)')?/gu;
  for (const [name, mode] of [
    ['smoke_serving', 'serving'],
    ['smoke_maintenance', 'maintenance'],
  ]) {
    const text = body(name);
    assert.equal(
      text.replace(literalCall, '').replace(/&&|\\\n|\s/gu, ''),
      '',
      `${name} is only literal page_ok checks`,
    );
    const calls = [...text.matchAll(literalCall)];
    assert.ok(calls.length > 0, `${name} has page_ok checks`);
    for (const [, path, code, screen] of calls) {
      const id = classifyPublic({ mode, path });
      const row = rowById.get(id);
      if (row.form === 'web') {
        // Web이 내는 page는 200이고 정적 화면 이름을 보지 않는다.
        if (code !== '200' || screen !== undefined)
          problems.push(`${name} ${path} ${code} → ${id}`);
      } else if (
        row.form !== 'page' ||
        Number(code) !== row.status ||
        screen !== screenOf(pageTitles[row.page])
      ) {
        problems.push(`${name} ${path} ${code} '${screen}' → ${id} (${row.status} ${row.page})`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('the README path and response table is the table rendered, and its prose repeats no status, Retry-After or row path', () => {
  const readme = readFileSync(resolve(repoRoot, 'infra/user-host/README.md'), 'utf8');
  const start = readme.indexOf('\n### 경로와 응답\n');
  assert.ok(start >= 0, 'README has the 경로와 응답 section');
  const end = readme.indexOf('\n### ', start + 1);
  const section = readme.slice(start, end);
  const lines = section.split('\n');
  const tableLines = lines.filter((line) => line.startsWith('|'));
  const cells = (line) =>
    line
      .trim()
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
  assert.deepEqual(cells(tableLines[0]), ['Listener', '요청', '응답']);
  assert.deepEqual(
    tableLines.slice(2).map(cells),
    table.rows.map((row) => renderReadmeRow(row, { routes, pageTitles })),
  );
  const prose = lines
    .filter((line) => !line.startsWith('|'))
    .join(' ')
    .replace(/\s+/gu, ' ');
  // 상태 번호와 Retry-After 값은 표에만 둔다(사본이 하나만 남게).
  assert.doesNotMatch(prose, /\b[1-5]\d{2}\b/u);
  assert.doesNotMatch(prose, /Retry-After/u);
  // 행 조건의 경로도 표에만 둔다: 산문 code span 가운데 표 행 경로(끝 slash 무시)와 같은 것이 없다. 뿌리 `/`는 뺀다.
  const trimmed = (path) => path.replace(/\/+$/u, '');
  const rowPathSet = new Set(
    table.rows
      .flatMap((row) => rowPaths(row, routes) ?? [])
      .map(trimmed)
      .filter(Boolean),
  );
  assert.deepEqual(
    [...prose.matchAll(/`([^`]+)`/gu)]
      .map((match) => match[1])
      .filter((span) => rowPathSet.has(trimmed(span))),
    [],
  );
  const code = (value) => `\`${value}\``;
  assert.ok(
    prose.includes(
      `공개 listener(HTTPS·HTTP)의 모든 응답에 ${table.headers.public.map(code).join('·')}를 붙이고, HTTPS 응답에는 ${table.headers.https.map(code).join('·')}도 붙인다. private listener 응답에는 붙이지 않는다.`,
    ),
    'README states the common headers rule of the table',
  );
});

// Web Proxy(apps/web/src/proxy.ts)는 로그인 cookie 없는 요청을 보호 경로에서 로그인 화면으로 보낸다(307). smoke는 cookie 없이
// 요청하므로, ingress가 Web으로 보내는 serving case(행 form web)는 proxy.ts에서 읽은 규칙이 redirect하면 그 Location의 307을,
// 아니면 Web 응답을 기대해야 한다. 다섯째 승격 셋째 PR #1284의 Web CD 외부 smoke가 보호 화면 다섯을 Web 200으로 기대해
// 막혔다(stub Web은 모든 경로 200이라 CI가 보지 못했다). 열린 page마다 그 기대의 serving case가 있어야 하므로 보호 경로가 늘거나 줄면 표를 함께 고친다.
function webProxyCaseProblems(cases, rules) {
  const problems = [];
  for (const testCase of cases) {
    if (testCase.mode !== 'serving' && testCase.mode !== 'rate-limit') continue;
    if (rowById.get(classifyPublic(testCase))?.form !== 'web') continue;
    // The writing page keeps part of its query in `next`, so the query goes with the path nginx decoded.
    const query = testCase.path.includes('?')
      ? testCase.path.slice(testCase.path.indexOf('?'))
      : '';
    const location = webProxyRedirect(rules, normalizeUri(testCase.path) + query);
    const label = `${testCase.mode} ${testCase.method ?? 'GET'} ${testCase.path}`;
    if (location === null) {
      if (testCase.expect.webRedirect)
        problems.push(`${label}: expects a login redirect the Web Proxy does not make`);
      continue;
    }
    if (
      !testCase.expect.webRedirect ||
      testCase.expect.status !== 307 ||
      testCase.expect.location !== location
    )
      problems.push(`${label}: the Web Proxy answers 307 ${location} without a login cookie`);
  }
  for (const page of OPENED_PAGES) {
    const location = webProxyRedirect(rules, page);
    const covered = cases.some(
      (testCase) =>
        testCase.mode === 'serving' &&
        testCase.path === page &&
        testCase.scheme === undefined &&
        testCase.host === undefined &&
        (location === null ? testCase.expect.web : testCase.expect.location === location),
    );
    if (!covered)
      problems.push(
        `opened page ${page}: no serving case expecting ${location === null ? 'the Web page' : `307 ${location}`}`,
      );
  }
  return problems;
}

test('every smoke case that reaches Web expects what the Web Proxy answers a request without a login cookie', () => {
  const rules = readWebProxyRedirect(repoRoot);
  assert.ok(rules.protectedPrefixes.includes('/account'), 'the protected prefixes are read');
  assert.deepEqual(webProxyCaseProblems(INGRESS_SMOKE_CASES, rules), []);
  // the smoke table's own rule (loginRedirect) and the source rule agree on a path with a query
  assert.equal(loginRedirect('/account?x=1').location, webProxyRedirect(rules, '/account?x=1'));
});

// 고객센터 작성 주소만 정해 둔 query를 `next`에 담는다. smoke 표에는 이의 신청 주소 하나만 있으므로 나머지 규칙의 기대값을 여기에 손으로 쓴다.
test('the Web Proxy keeps the writing page query in next: one plain value for each name, nothing else', () => {
  const rules = readWebProxyRedirect(repoRoot);
  const nextOf = (path) =>
    new URL(webProxyRedirect(rules, path), 'http://web.invalid').searchParams.get('next');
  assert.equal(
    nextOf('/support/inquiries/new?faq=f1&category=APPEAL&appeal=REPORT_RESULT&related=r-1'),
    '/support/inquiries/new?category=APPEAL&appeal=REPORT_RESULT&related=r-1&faq=f1',
  );
  assert.equal(
    nextOf('/support/inquiries/new?category=BUG&category=OTHER&related=%2Fmain&x=1&faq=f1'),
    '/support/inquiries/new?faq=f1',
  );
  assert.equal(nextOf('/support/inquiries/new?x=1'), '/support/inquiries/new');
  assert.equal(nextOf('/support/inquiries?category=BUG'), '/support/inquiries');
  // the help center home and the FAQ open without a login
  assert.equal(webProxyRedirect(rules, '/support'), null);
  assert.equal(webProxyRedirect(rules, '/support/faq?category=BUG'), null);
});

test('a protected path added to or dropped from the Web Proxy fails the smoke table check', () => {
  const rules = readWebProxyRedirect(repoRoot);
  const dropped = {
    ...rules,
    protectedPrefixes: rules.protectedPrefixes.filter((p) => p !== '/reconsent'),
  };
  assert.ok(
    webProxyCaseProblems(INGRESS_SMOKE_CASES, dropped).some((problem) =>
      problem.includes('/reconsent'),
    ),
  );
  const added = { ...rules, protectedPrefixes: [...rules.protectedPrefixes, '/signup'] };
  assert.ok(
    webProxyCaseProblems(INGRESS_SMOKE_CASES, added).some((problem) =>
      problem.includes('/signup: the Web Proxy answers 307 /login?next=%2Fsignup'),
    ),
  );
  // a matcher that no longer covers a protected screen means the Proxy does not run there
  const unmatched = { ...rules, matcher: rules.matcher.filter((p) => p !== '/account/:path*') };
  assert.ok(
    webProxyCaseProblems(INGRESS_SMOKE_CASES, unmatched).some((problem) =>
      problem.includes('/account/devices: expects a login redirect the Web Proxy does not make'),
    ),
  );
});

test('the Web Proxy reader stops when the login redirect changes its form', () => {
  const source = readFileSync(resolve(repoRoot, WEB_PROXY_FILE), 'utf8');
  assert.deepEqual(parseWebProxyRedirect(source), readWebProxyRedirect(repoRoot));
  // next carrying the query, or another redirect target form, is a change the smoke expectations must follow
  for (const changed of [
    source.replace(
      "loginUrl.searchParams.set('next', returnTarget(pathname, request.nextUrl.searchParams));",
      "loginUrl.searchParams.set('next', pathname + request.nextUrl.search);",
    ),
    source.replace("new URL('/login', request.url)", 'new URL(LOGIN_PATH, request.url)'),
    source.replace('if (isProtectedRoute && !hasAuthTransport) {', 'if (isProtectedRoute) {'),
    // a pathname that carries the query, or a protected path let through before the redirect
    source.replace(
      'const pathname = request.nextUrl.pathname;',
      'const pathname = request.nextUrl.pathname + request.nextUrl.search;',
    ),
    source.replace(
      'const hasAuthTransport',
      "if (pathname === '/reconsent') return NextResponse.next();\n  const hasAuthTransport",
    ),
  ]) {
    assert.notEqual(changed, source);
    assert.throws(() => parseWebProxyRedirect(changed), /login redirect is not in the form/u);
  }
  // the return address kept another way: a repeated name let through, another value form, another path form
  for (const changed of [
    source.replace('values.length === 1 && ', ''),
    source.replace('[`${name}=${values[0]}`]', '[`${name}=${values.join()}`]'),
    source.replace(/^const RETURN_QUERY_VALUE = .*$/mu, 'const RETURN_QUERY_VALUE = ANY_VALUE;'),
    source.replace(/^const RETURN_QUERY_PATH = .*$/mu, 'const RETURN_QUERY_PATH = NEW_INQUIRY;'),
  ]) {
    assert.notEqual(changed, source);
    assert.throws(() => parseWebProxyRedirect(changed), /return address is not in the form/u);
  }
});

// smoke Web은 바깥 경로가 없는 network에서만 돈다(운영 Sentry로 보내지 않음). container의 /proc/net/route에 기본 경로가 있으면
// smoke가 멈추고, 모르는 출력이면 경로 없음으로 넘기지 않는다.
test('the smoke Web route check finds a default route and refuses output it does not know', () => {
  const header = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask';
  const own = 'eth0\t0050A8C0\t00000000\t0001\t0\t0\t0\t00FFFFFF';
  const outside = 'eth0\t00000000\t0150A8C0\t0003\t0\t0\t0\t00000000';
  assert.equal(hasDefaultRoute(`${header}\n${own}\n`), false);
  assert.equal(hasDefaultRoute(`${header}\n${outside}\n${own}\n`), true);
  assert.equal(hasDefaultRoute(`${header}\n`), false);
  assert.throws(() => hasDefaultRoute(''), /unexpected/u);
});
