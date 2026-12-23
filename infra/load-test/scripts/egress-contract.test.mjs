import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

import { EGRESS_RULES, egressProblems } from './egress-contract.mjs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test.each(Object.keys(EGRESS_RULES))('%s keeps the agreed rules', (name) => {
  assert.deepEqual(egressProblems(name, read(name)), []);
});

test.each([
  [
    'reference-egress.nft',
    'tcp dport { 53, 5432 } accept',
    'tcp dport { 53, 443, 5432 } accept',
    'container_out',
  ],
  [
    'reference-egress.nft',
    '    counter name container_rejected reject with icmpx admin-prohibited\n',
    '',
    'container_out',
  ],
  ['reference-egress.nft', '    iifname "docker0" jump container_out\n', '', 'forward'],
  ['load-egress.nft', 'tcp dport { 443, 8026 }', 'tcp dport { 22, 443, 8026 }', 'k6_out'],
  [
    'load-egress.nft',
    'counter name k6_rejected reject with tcp reset',
    'counter name k6_rejected accept',
    'k6_out',
  ],
  [
    'load-egress.nft',
    'counter name k6_rejected reject with icmpx',
    'counter name k6_rejected accept with icmpx',
    'k6_out',
  ],
  [
    'load-egress.nft',
    '    counter name k6_rejected reject with icmpx admin-prohibited\n',
    '',
    'k6_out',
  ],
  ['load-egress.nft', '    meta skuid "dormduri-k6" jump k6_out\n', '', 'output'],
  ['load-egress.nft', 'ip daddr __REFERENCE_ADDRESS__ ', '', 'k6_out'],
])('%s refuses a weaker rule (%s)', (name, from, to, chain) => {
  const text = read(name);
  assert.ok(text.includes(from));
  assert.deepEqual(egressProblems(name, text.replace(from, to)), [
    `${name}: chain ${chain} is not the agreed rules`,
  ]);
});

test('k6 runs as its own user and trusts nothing but the reference certificate', () => {
  const bin = mkdtempSync(join(tmpdir(), 'run-k6-'));
  try {
    // runuser 대신 받은 인자를 한 줄씩 낸다.
    writeFileSync(join(bin, 'runuser'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    const script = fileURLToPath(new URL('./run-k6.sh', import.meta.url));
    const output = execFileSync('bash', [script, 'run', 'a b.js'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    const root = '/opt/dormduri-load-test';
    assert.deepEqual(output.trimEnd().split('\n'), [
      ...['-u', 'dormduri-k6', '--', 'env', 'HOME=/var/empty', 'K6_NO_USAGE_REPORT=true'],
      ...[`SSL_CERT_FILE=${root}/reference-ca.pem`, `SSL_CERT_DIR=${root}/no-certificates`],
      ...[`${root}/bin/k6`, 'run', 'a b.js'],
    ]);
  } finally {
    rmSync(bin, { recursive: true });
  }
});
