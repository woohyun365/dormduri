import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { API_SECRET_KEY_PATTERN } from './constants.mjs';
import { canonicalJson, checkJson, runnerDigest, runnerFiles, writeJson } from './files.mjs';
import { validateJson } from './json-schema.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');

const result = {
  schemaVersion: 1,
  status: 'success',
  reason: null,
  detail: null,
  hiddenTest: { exitCode: 0, passed: true },
  collectError: null,
  binaryFiles: [],
  scopeViolations: [],
  questions: 0,
  outOfTableQuestions: 0,
  deniedPermissionRequests: 0,
  rateLimitRetries: 0,
  durationMs: 10,
  reviewRunner: null,
};

test('an output record with a field outside its schema or a missing field is refused unwritten', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-files-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(checkJson('result', result), []);
  const missing = { ...result };
  delete missing.questions;
  for (const [name, value] of [
    ['extra', { ...result, note: 'x' }],
    ['missing', missing],
  ]) {
    const path = join(root, `${name}.json`);
    assert.throws(() => writeJson(path, 'result', value), { code: 'schema-invalid' }, name);
    assert.equal(existsSync(path), false);
  }
  writeJson(join(root, 'ok.json'), 'result', result);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'ok.json'), 'utf8')), result);
});

test('the schema reader refuses a keyword it does not check', () => {
  assert.throws(
    () => validateJson({ type: 'object', propertyNames: { pattern: 'a' } }, {}),
    /unsupported schema keyword/u,
  );
  assert.throws(() => checkJson('no-such-schema', {}), /unknown schema/u);
});

test('the runner digest covers runner files and leaves out tests, fixtures and documents', (t) => {
  const files = runnerFiles();
  for (const file of [
    'Dockerfile',
    'compose.yml',
    'constants.mjs',
    'container/answer-server.mjs',
    'schemas/spec.schema.json',
  ])
    assert.ok(files.includes(file), file);
  assert.equal(
    files.some(
      (file) => file.endsWith('.test.mjs') || file.startsWith('fixtures/') || file.endsWith('.md'),
    ),
    false,
  );
  const root = mkdtempSync(join(tmpdir(), 'eval-digest-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(import.meta.dirname, root, { recursive: true });
  const before = runnerDigest(root);
  assert.equal(before, runnerDigest());
  writeFileSync(join(root, 'README.md'), 'changed\n', { flag: 'a' });
  assert.equal(runnerDigest(root), before);
  writeFileSync(join(root, 'Dockerfile'), '# changed\n', { flag: 'a' });
  assert.notEqual(runnerDigest(root), before);
});

test('the API secret key pattern is the tracked-scope pattern', () => {
  const source = readFileSync(join(repoRoot, 'scripts/git/tracked-scope.mjs'), 'utf8');
  const literal = /\['API secret key', (\/.+\/u)\]/u.exec(source)?.[1];
  assert.ok(literal, 'tracked-scope.mjs names the API secret key pattern');
  assert.equal(String(API_SECRET_KEY_PATTERN), literal);
});

// The image label and sameness form: object keys sorted at every level, arrays kept in their order.
test('canonical JSON sorts object keys at every level and keeps array order', () => {
  assert.equal(
    canonicalJson({ b: 1, a: [{ d: 1, c: [2, 1] }, 'x'], c: null }),
    '{"a":[{"c":[2,1],"d":1},"x"],"b":1,"c":null}',
  );
});
