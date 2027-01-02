import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MEMBER_PACES, STAGES } from './stages.js';

const root = join(process.cwd(), 'test/stress/reference');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const k6Files = readdirSync(join(root, 'k6')).map((name) => `k6/${name}`);
const nodeFiles = readdirSync(root).filter((name) => name.endsWith('.mjs'));
const importsOf = (source: string) =>
  [...source.matchAll(/(?:from|import) '([^']+)'/gu)].map(([, name]) => name ?? '');

describe('부하 script의 계약', () => {
  it('단계마다 script가 있고 capacity는 그 profile을 안다', () => {
    for (const { script, profile } of Object.values(STAGES)) {
      expect(existsSync(join(root, `k6/${script}.k6.js`))).toBe(true);
      if (script === 'capacity')
        expect(read('k6/capacity.k6.js')).toMatch(new RegExp(`'?${profile}'?: `, 'u'));
    }
  });

  it.each(k6Files)('%s은 k6와 이 디렉터리만 import한다', (path) => {
    for (const name of importsOf(read(path))) expect(name).toMatch(/^(k6(\/|$)|\.\.?\/)/u);
  });

  it.each(nodeFiles)('%s은 npm package를 import하지 않는다', (path) => {
    for (const name of importsOf(read(path))) expect(name).toMatch(/^(node:|\.\.?\/)/u);
  });

  it('준비 요청만 메일이 닿은 뒤 code를 확인하기 전에 잠깐 기다린다', () => {
    expect(read('k6/client.js')).toMatch(
      /if \(operation\.startsWith\('prepare-'\)\) sleep\(1 \+ Math\.random\(\)\);\s+return found\.json\('code'\);/u,
    );
  });

  it('대입 단계의 정상 로그인은 첫 반복에서 한 간격에 고르게 흩어진다', () => {
    const guessing = /function guessing\([\s\S]*?\n\}/u.exec(read('k6/capacity.k6.js'))?.[0] ?? '';
    expect(guessing).toMatch(
      /if \(slot >= ATTACK_ADDRESSES && exec\.vu\.iterationInScenario === 0\)\s+sleep\(\s+\(\(slot - ATTACK_ADDRESSES\) \/ \(LOAD_ADDRESS_COUNT - ATTACK_ADDRESSES\)\) \*\s+NORMAL_LOGIN_SECONDS \*\s+run\.scale,?\s+\);[\s\S]*setPhase\(/u,
    );
  });

  it('주소를 적는 header는 제한 시험의 위조 한 곳에만 있다', () => {
    const found = k6Files.flatMap((path) =>
      [
        ...read(path).matchAll(
          /^(?!\s*\/\/).*(x-forwarded|x-real-ip|forwarded|cf-connecting|bypass).*$/gimu,
        ),
      ].map(([line]) => `${path}: ${line.trim()}`),
    );
    expect(found).toEqual([
      "k6/addresses.k6.js: attempt(person, 'limit-forged', { 'X-Forwarded-For': forged });",
    ]);
  });

  it('참조 환경의 Web과 code 읽기 말고 다른 곳을 부르지 않는다', () => {
    const urls = k6Files.flatMap((path) =>
      [...read(path).matchAll(/https?:\/\/[^`'"\s]+/gu)].map(([url]) => url),
    );
    expect(new Set(urls)).toEqual(
      new Set(['https://${SITE}', 'http://${run.referenceAddress}:8026']),
    );
  });

  it('알림 연결은 참조 환경의 이름으로만 열고 브라우저와 같은 Origin을 붙인다', () => {
    const sockets = k6Files.flatMap((path) =>
      [...read(path).matchAll(/wss?:\/\/[^`'"\s]+/gu)].map(([url]) => url),
    );
    expect(sockets).toEqual(['wss://${SITE}/socket.io/?EIO=4&transport=websocket']);
    expect(read('k6/members.js')).toMatch(
      /new WebSocket\(SOCKET_URL, null, \{\s*headers: \{ Origin: ORIGIN \}/u,
    );
  });

  it('연결을 쥔 회원은 sleep과 기다리는 요청을 부르지 않는다', () => {
    const code = read('k6/members.js').replace(/^\s*\/\/.*$/gmu, '');
    expect(code).not.toMatch(/\b(?:sleep|get|post|call|logIn|requestCode)\(/u);
    expect(importsOf(code)).not.toContain('k6');
  });

  it('회원의 요청 이름은 가입하는 사람의 것과 섞이지 않고, 경로는 적힌 고정 값이다', () => {
    const requests = [...read('k6/members.js').matchAll(/\bask\(([^)]*)/gu)].map(([, args]) =>
      (args ?? '').split(',').map((part) => part.trim()),
    );
    expect(requests).toHaveLength(9);
    for (const [method, path, operation] of requests) {
      expect(method).toMatch(/^'(GET|POST)'$/u);
      expect(path).toMatch(/^'\/api\/[a-z0-9/-]*(\?[a-z]+=[A-Za-z0-9]+)?'$/u);
      expect(operation).toMatch(/^'(member-[a-z-]+|prepare-login)'$/u);
    }
  });

  it('섞음의 회원은 1분마다 정한 화면을 하나씩 모두 읽고, 다시 붙는 회원은 알림 목록만 읽는다', () => {
    const screens = /const SCREENS = \[\n([\s\S]*?)\n\];/u.exec(read('k6/members.js'))?.[1] ?? '';
    const lines = screens.split('\n').map((line) => line.trim());
    expect(lines[0]).toBe('readList,');
    expect(lines.slice(1).map((line) => /ask\('GET', '([^']+)'/u.exec(line)?.[1])).toEqual([
      '/api/notices?limit=20',
      '/api/notices/banner',
      '/api/users/me',
      '/api/support/tickets',
    ]);
    expect(MEMBER_PACES.mixed).toMatchObject({ screens: lines.length, roundSeconds: 60 });
    expect(MEMBER_PACES.reconnect.screens).toBe(1);
  });

  it('연결과 도착의 tag는 번호와 정한 이름뿐이라 회원·알림의 값이 들지 않는다', () => {
    const code = read('k6/members.js');
    expect(code.match(/arrivals\.add\(/gu)).toHaveLength(1);
    expect(code).toMatch(
      /arrivals\.add\(delay, \{ member: String\(index\), connection: String\(connection\) \}\)/u,
    );
    expect(code.match(/connections\.add\(/gu)).toHaveLength(1);
    expect(code).toMatch(
      /connections\.add\(1, \{\s*event,\s*reason,\s*member: String\(index\),\s*connection: String\(connection\),\s*\}\)/u,
    );
  });

  it('제한 시험의 정상 섞음은 반복을 이어 가 새 계정과 빈 cookie로 돈다', () => {
    const script = read('k6/addresses.k6.js');
    expect(script).toMatch(/limits: \{ executor: 'constant-vus'/u);
    // 한 반복 안에서 섞음을 되풀이하면 같은 계정으로 다시 가입하려다 오지 않는 메일을 기다린다.
    expect(script).not.toMatch(/while [^\n]*journey\(/u);
  });

  it('요청 기록의 경로는 script에 적힌 고정 값이라 계정 값이 들지 않는다', () => {
    const paths = k6Files.flatMap((path) =>
      [
        ...read(path).matchAll(
          /(?<!\.)\b(?:get|post|call|requestCode|passed)\((`[^`]*`|'[^']*')/gu,
        ),
      ].map(([, first]) => first ?? ''),
    );
    expect(paths.length).toBeGreaterThan(10);
    for (const path of paths) expect(path).toMatch(/^'(GET|POST|\/[a-z0-9/-]*)'$/u);
  });

  it.each(k6Files)('%s은 console에 쓰지 않는다', (path) => {
    expect(read(path)).not.toContain('console.');
  });

  it('결과 tag는 정한 이름뿐이라 주소·비밀번호·code가 들지 않는다', () => {
    const client = read('k6/client.js');
    expect(client).toContain("systemTags: ['status', 'name', 'scenario', 'error_code']");
    expect(client).toContain('tags: { name: operation }');
    expect(client).toMatch(
      /operationTime\.add\(response\.timings\.duration, \{\s*operation,\s*outcome,\s*path,\s*slot: String\(addressSlot\(\)\),\s*\}\)/u,
    );
  });
});
