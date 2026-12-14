import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { readEnvFile, resolveOutput } from './environment.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const KEY = 'sk-test-value-that-must-not-appear';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'eval-environment-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  mkdirSync(checkout);
  const write = (path, text, mode = 0o600) => {
    writeFileSync(path, text);
    chmodSync(path, mode);
    return path;
  };
  return { root, checkout, write };
}

const refusal = (code) => (error) => {
  assert.equal(error.code, code);
  assert.equal(String(error.message).includes(KEY), false, 'the key never appears in the error');
  assert.equal(String(error.stack).includes(KEY), false);
  return true;
};

test('an env file inside the checkout is refused', (t) => {
  const { checkout, write } = setup(t);
  // A name that starts with '..' is still inside the checkout.
  for (const name of ['eval.env', '..env']) {
    const path = write(join(checkout, name), `ANTHROPIC_API_KEY=${KEY}\n`);
    assert.throws(() => readEnvFile(path, { checkout }), refusal('env-file-location'), name);
  }
});

test('an env file readable by others is refused', (t) => {
  const { root, checkout, write } = setup(t);
  const path = write(join(root, 'eval.env'), `ANTHROPIC_API_KEY=${KEY}\n`, 0o644);
  assert.throws(() => readEnvFile(path, { checkout }), refusal('env-file-mode'));
});

for (const [name, text] of [
  ['a second line', `ANTHROPIC_API_KEY=${KEY}\nOTHER=${KEY}\n`],
  ['another variable', `OTHER_KEY=${KEY}\n`],
  ['an export prefix', `export ANTHROPIC_API_KEY=${KEY}\n`],
])
  test(`an env file with ${name} is refused`, (t) => {
    const { root, checkout, write } = setup(t);
    const path = write(join(root, 'eval.env'), text);
    assert.throws(() => readEnvFile(path, { checkout }), refusal('env-file-shape'));
  });

test('an env file outside the checkout with mode 600 and one key line is read', (t) => {
  const { root, checkout, write } = setup(t);
  assert.deepEqual(
    readEnvFile(write(join(root, 'eval.env'), `ANTHROPIC_API_KEY=${KEY}\n`), { checkout }),
    {
      key: KEY,
    },
  );
  assert.deepEqual(
    readEnvFile(write(join(root, 'empty.env'), 'ANTHROPIC_API_KEY=\n'), { checkout }),
    {
      key: '',
    },
  );
});

test('--output is required and has no default', () => {
  assert.throws(() => resolveOutput(undefined, { repoRoot }), { code: 'output-required' });
  assert.throws(() => resolveOutput('  ', { repoRoot }), { code: 'output-required' });
});

test('an output on a tracked path or outside the ignored manifest roots is refused', () => {
  for (const output of ['scripts/ops/eval/out', 'docs/eval', '.artifacts/README.md'])
    assert.throws(
      () => resolveOutput(join(repoRoot, output), { repoRoot }),
      { code: 'output-location' },
      output,
    );
});

test('an output outside the repository is accepted', (t) => {
  const { root } = setup(t);
  assert.equal(resolveOutput(join(root, 'out'), { repoRoot }), join(root, 'out'));
});
