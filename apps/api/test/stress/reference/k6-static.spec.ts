import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { STAGES } from './stages.js';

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
