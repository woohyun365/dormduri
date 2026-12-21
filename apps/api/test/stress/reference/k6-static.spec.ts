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

  it.each(k6Files)('%s은 console에 쓰지 않는다', (path) => {
    expect(read(path)).not.toContain('console.');
  });

  it('결과 tag는 정한 이름뿐이라 주소·비밀번호·code가 들지 않는다', () => {
    const client = read('k6/client.js');
    expect(client).toContain("systemTags: ['status', 'name', 'scenario', 'error_code']");
    expect(client).toContain('tags: { name: operation }');
    expect(client).toMatch(
      /operationTime\.add\(response\.timings\.duration, \{\s*operation,\s*outcome,\s*slot: String\(addressSlot\(\)\),\s*\}\)/u,
    );
  });
});
