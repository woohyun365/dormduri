import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  compareVersions,
  findMinimumVersionViolations,
  lockResolutionVersions,
} from '../repo/dependency-health-contract.mjs';
import {
  buildDependencyAlertInventory,
  parseDependencyAlertClassification,
} from './dependency-alert-inventory.mjs';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

const classification = parseDependencyAlertClassification(
  JSON.parse(
    readFileSync(
      resolve(process.cwd(), 'scripts/ops/fixtures/dependency-alert-classification.json'),
      'utf8',
    ),
  ),
);

function alert({ number, packageName, severity = 'high', scope = 'runtime' }) {
  return {
    number,
    state: 'open',
    created_at: '2026-08-21T00:00:00Z',
    dismissed_at: null,
    fixed_at: null,
    dependency: {
      package: { ecosystem: 'npm', name: packageName },
      manifest_path: 'pnpm-lock.yaml',
      relationship: 'transitive',
      scope,
    },
    security_advisory: { ghsa_id: `GHSA-test-${number}`, severity },
    security_vulnerability: {
      vulnerable_version_range: '< 9.9.9',
      first_patched_version: { identifier: '9.9.9' },
    },
  };
}

test('maps every alert to an owner and reachability classification', () => {
  const result = buildDependencyAlertInventory(
    [
      alert({ number: 1, packageName: 'ws' }),
      alert({ number: 2, packageName: 'hono', scope: 'development' }),
    ],
    classification,
  );

  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.packageCount, 2);
  assert.deepEqual(result.summary.bySeverity, { high: 2 });
  assert.equal(result.alerts[0].owner, 'api-realtime-and-storybook');
  assert.equal(result.alerts[1].classification, 'shipped-not-called');
});

test('fails closed when a new vulnerable package has no classification', () => {
  assert.throws(
    () =>
      buildDependencyAlertInventory(
        [alert({ number: 3, packageName: 'unknown-package' })],
        classification,
      ),
    /missing package classification/u,
  );
});

test('names every unclassified package in one failure, not only the first (#711)', () => {
  assert.throws(
    () =>
      buildDependencyAlertInventory(
        [
          alert({ number: 4, packageName: 'zz-unclassified', severity: 'low' }),
          alert({ number: 5, packageName: 'ws' }),
          alert({ number: 6, packageName: 'aa-unclassified', severity: 'medium' }),
          alert({ number: 7, packageName: 'aa-unclassified', severity: 'critical' }),
        ],
        classification,
      ),
    (error) => {
      assert.equal(
        error.message,
        'missing package classification: aa-unclassified (2 alerts, max critical), zz-unclassified (1 alerts, max low)',
      );
      return true;
    },
  );
});

test('critical alerts need an owner and known reachability like high alerts', () => {
  const input = structuredClone(classification);
  input.packages.push({
    name: 'unknown-reachability',
    owner: 'web-runtime',
    parent: 'apps/web',
    classification: 'unknown',
    action: 'runtime-remediation',
  });
  assert.throws(
    () =>
      buildDependencyAlertInventory(
        [alert({ number: 8, packageName: 'unknown-reachability', severity: 'critical' })],
        input,
      ),
    /unowned high or critical alerts: 8/u,
  );
});

test('alerts without a patched release need mitigation and revisit whatever the action', () => {
  const unpatched = alert({ number: 10, packageName: 'hono' });
  unpatched.security_vulnerability.first_patched_version = null;
  assert.throws(
    () => buildDependencyAlertInventory([unpatched], classification),
    /unpatched alerts without mitigation and revisit: 10/u,
  );

  const input = structuredClone(classification);
  Object.assign(
    input.packages.find(({ name }) => name === 'hono'),
    { mitigation: 'Not reachable from request input.', revisit: 'Review by 2026-11-29.' },
  );
  assert.doesNotThrow(() => buildDependencyAlertInventory([unpatched], input));
});

test('reports classifications without an open alert as stale instead of failing', () => {
  const result = buildDependencyAlertInventory(
    [alert({ number: 9, packageName: 'ws' })],
    classification,
  );

  assert.ok(result.staleClassifications.includes('hono'));
  assert.ok(!result.staleClassifications.includes('ws'));
  assert.equal(result.staleClassifications.length, classification.packages.length - 1);
});

test('rejects duplicate classification owners', () => {
  const input = structuredClone(classification);
  input.packages.push(structuredClone(input.packages[0]));
  assert.throws(() => parseDependencyAlertClassification(input), /duplicate package/u);
});

test('security policy stays private-reporting-first and honest about support', () => {
  const publicPolicy = readFileSync(resolve(process.cwd(), '.github/SECURITY.md'), 'utf8');
  const internalPolicy = readFileSync(
    resolve(process.cwd(), 'docs/policies/dependency-security.md'),
    'utf8',
  );

  assert.match(publicPolicy, /has not published a production release/u);
  assert.match(publicPolicy, /Do not open a public GitHub issue/u);
  assert.match(publicPolicy, /woohyun365@gmail\.com/u);
  assert.match(internalPolicy, /Release NO-GO/u);
  assert.match(internalPolicy, /미분류 high alert/u);
  assert.doesNotMatch(`${publicPolicy}\n${internalPolicy}`, /Phase [0-9]/u);
});

// The advisories behind this repository's Dependabot alerts up to 2026-12-13, fixed or still open on the default branch
// (the alert API no longer returns withdrawn ones), as the alert names them: the package and its vulnerable version
// range (security_vulnerability.vulnerable_version_range), one row per package and range with the advisories that
// share it. No version the lockfile resolves may fall inside a range, so a fixed package cannot come back under another
// vulnerable patch. A PR that fixes an alert adds the alert's row here instead of a version string (#1149); an alert a
// Renovate security PR closes on its own gets its row at the monthly inventory check in
// docs/development/github/dependency-updates.md. Two rows come from the advisory database, not an alert: js-yaml
// GHSA-2883-xcg3-v3hh (the lock reached 4.3.2 before an alert opened) and deepmerge GHSA-gcqx-w48m-w2h4 (withdrawn
// 2026-11-16, kept as the reappearance guard #766 added).
// @fastify/proxy-addr 5.1.0 and baseline-browser-mapping 2.10.37 have no advisory; the lock resolution floors below
// keep them out.
const ADVISORY_RANGES = [
  ['@babel/core', '<= 7.29.0', ['GHSA-4x5r-pxfx-6jf8']],
  ['@hono/node-server', '< 1.19.13', ['GHSA-92pp-h63x-v22m']],
  ['@hono/node-server', '< 1.19.15', ['GHSA-frvp-7c67-39w9']],
  ['@humanfs/node', '< 0.16.8', ['GHSA-p498-v437-472g']],
  ['@sentry/nextjs', '>= 10.0.0-alpha.0, < 10.75.2', ['GHSA-mchm-gjx6-7h55']],
  ['@vitest/mocker', '>= 5.0.0-beta.1, < 5.0.3', ['GHSA-qxg6-89mg-rqv8']],
  ['@vitest/mocker', '>= 5.0.0-rc.2, < 5.0.3', ['GHSA-xp26-3454-mjgp']],
  ['body-parser', '>= 2.0.0, < 2.3.0', ['GHSA-v422-hmwv-36x6']],
  ['body-parser', '>= 2.0.0, < 2.4.0', ['GHSA-27r3-jxmh-p828']],
  ['brace-expansion', '< 1.1.13', ['GHSA-f886-m6hf-6m8v']],
  ['brace-expansion', '< 1.1.16', ['GHSA-3jxr-9vmj-r5cp']],
  ['brace-expansion', '< 1.1.17', ['GHSA-mh99-v99m-4gvg']],
  ['brace-expansion', '< 1.1.18', ['GHSA-rgw5-rvv9-x895']],
  ['brace-expansion', '< 1.1.19', ['GHSA-6j4f-fj2g-mc7p']],
  ['brace-expansion', '< 1.1.20', ['GHSA-qhr7-859c-m2p7']],
  ['brace-expansion', '< 1.1.21', ['GHSA-q2hr-2g5m-vwhr']],
  ['brace-expansion', '>= 2.0.0, < 2.1.5', ['GHSA-6j4f-fj2g-mc7p']],
  ['brace-expansion', '>= 2.0.0, < 2.1.6', ['GHSA-qhr7-859c-m2p7']],
  ['brace-expansion', '>= 2.0.0, < 2.1.7', ['GHSA-q2hr-2g5m-vwhr']],
  ['brace-expansion', '>= 3.0.0, < 5.0.7', ['GHSA-3jxr-9vmj-r5cp']],
  ['brace-expansion', '>= 4.0.0, < 5.0.8', ['GHSA-mh99-v99m-4gvg']],
  ['brace-expansion', '>= 4.0.0, < 5.0.9', ['GHSA-rgw5-rvv9-x895']],
  ['brace-expansion', '>= 4.0.0, < 5.0.10', ['GHSA-6j4f-fj2g-mc7p']],
  ['brace-expansion', '>= 4.0.0, < 5.0.11', ['GHSA-qhr7-859c-m2p7']],
  ['brace-expansion', '>= 4.0.0, < 5.0.12', ['GHSA-q2hr-2g5m-vwhr']],
  ['cross-spawn', '>= 7.0.0, < 7.1.0', ['GHSA-ghv9-86vm-4v8m']],
  ['deepmerge', '>= 4.2.0, <= 4.3.1', ['GHSA-gcqx-w48m-w2h4']],
  ['deepmerge-ts', '< 8.0.0', ['GHSA-ggr8-5vv4-36mx']],
  ['effect', '<= 3.22.0', ['GHSA-7589-6fvf-x4pw']],
  ['engine.io', '< 6.6.12', ['GHSA-v775-f652-7rv6']],
  ['engine.io', '>= 6.6.0, < 6.6.10', ['GHSA-2gc4-cqfq-p2gv']],
  ['esbuild', '>= 0.27.3, < 0.28.1', ['GHSA-g7r4-m6w7-qqqr']],
  ['fast-uri', '= 3.1.6', ['GHSA-58mr-gqgx-xq4g']],
  ['fast-uri', '>= 3.0.0, < 3.1.3', ['GHSA-4c8g-83qw-93j6']],
  ['fast-uri', '>= 3.0.0, <= 3.1.3', ['GHSA-v2hh-gcrm-f6hx']],
  ['fast-uri', '>= 3.0.0, < 3.1.5', ['GHSA-7p8r-x3mc-p8w7']],
  ['fast-uri', '>= 3.0.0, < 3.1.7', ['GHSA-qw65-cvwx-89v3']],
  ['fast-uri', '>= 3.0.0, < 3.1.8', ['GHSA-hrr3-gc8f-f4qj']],
  [
    'fast-uri',
    '>= 3.0.0, < 3.1.9',
    ['GHSA-333x-w4r6-6crp', 'GHSA-w74x-v6f9-j3xg', 'GHSA-xhq7-xmqj-769h'],
  ],
  ['fast-uri', '>= 3.1.3, < 3.1.9', ['GHSA-wjr9-j795-jxcr']],
  ['flatted', '< 3.4.0', ['GHSA-25h7-pfq9-p65f']],
  ['flatted', '<= 3.4.1', ['GHSA-rf6f-7fwh-wjgh']],
  ['form-data', '>= 4.0.0, < 4.0.6', ['GHSA-hmw2-7cc7-3qxx']],
  ['glob', '>= 9.0.0, < 13.0.7', ['GHSA-3g3m-2fjr-6pw4']],
  ['glob', '>= 13.0.5, <= 14.0.5', ['GHSA-qxr8-q827-836c']],
  ['glob', '>= 10.4.0, <= 15.0.4', ['GHSA-ph72-6qx5-m2gq']],
  ['glob', '>= 9.2.0, < 15.0.14', ['GHSA-w4g8-mp59-hhc3']],
  [
    'hono',
    '< 4.12.21',
    ['GHSA-2gcr-mfcq-wcc3', 'GHSA-3hrh-pfw6-9m5x', 'GHSA-f577-qrjj-4474', 'GHSA-xrhx-7g5j-rcj5'],
  ],
  [
    'hono',
    '< 4.12.25',
    [
      'GHSA-88fw-hqm2-52qc',
      'GHSA-j6c9-x7qj-28xf',
      'GHSA-rv63-4mwf-qqc2',
      'GHSA-wgpf-jwqj-8h8p',
      'GHSA-wwfh-h76j-fc44',
    ],
  ],
  ['hono', '< 4.12.34', ['GHSA-8j4g-w8fx-2239']],
  ['hono', '>= 3.8.0, < 4.12.34', ['GHSA-f23p-vx2j-j53r']],
  ['hono', '>= 4.0.0, < 4.12.27', ['GHSA-w62v-xxxg-mg59']],
  ['hono', '>= 4.3.3, < 4.12.27', ['GHSA-xgm2-5f3f-mvvc']],
  ['hono', '>= 4.7.0, < 4.12.34', ['GHSA-79qm-7rj5-m7r9']],
  ['hono', '>= 4.11.8, < 4.12.27', ['GHSA-hvrm-45r6-mjfj']],
  ['hono', '>= 4.12.0, < 4.12.34', ['GHSA-54fx-42gc-7vw4']],
  ['http-cache-semantics', '< 4.3.0', ['GHSA-f27v-pv5m-c5g6']],
  ['joi', '>= 18.0.0, < 18.2.9', ['GHSA-wr44-6hxh-3jwq']],
  ['js-yaml', '>= 4.0.0, <= 4.1.1', ['GHSA-h67p-54hq-rp68']],
  ['js-yaml', '>= 4.0.0, < 4.3.0', ['GHSA-52cp-r559-cp3m']],
  ['js-yaml', '>= 4.0.0, < 4.3.1', ['GHSA-5p4m-2wfm-xmqj']],
  ['js-yaml', '>= 4.0.0, < 4.3.2', ['GHSA-2883-xcg3-v3hh']],
  ['lodash', '>= 4.0.0, <= 4.17.23', ['GHSA-r5fr-rjxr-66jc']],
  ['minimatch', '>= 7.0.0, < 11.0.1', ['GHSA-g3hv-75wg-m249']],
  ['minimatch', '>= 11.0.6, <= 11.0.9', ['GHSA-3924-r96c-gp9w']],
  ['minimatch', '>= 11.0.0, <= 11.0.22', ['GHSA-69rp-mmxg-f33g']],
  ['minimatch', '>= 11.0.0, < 11.0.25', ['GHSA-p9q2-3w37-w9wr']],
  ['multer', '= 2.2.0', ['GHSA-qfvm-cv95-jqjf']],
  ['multer', '>= 1.0.0, < 2.2.0', ['GHSA-72gw-mp4g-v24j']],
  ['multer', '>= 2.0.0-alpha.1, < 2.2.0', ['GHSA-3p4h-7m6x-2hcm']],
  ['multer', '>= 2.0.0, < 2.5.0', ['GHSA-q7qp-rjg7-q26m']],
  ['multer', '>= 2.2.0, < 2.4.0', ['GHSA-3pph-fpjx-jg34']],
  ['mysql2', '< 3.22.0', ['GHSA-3f6p-5ww8-9rcr']],
  ['mysql2', '<= 3.23.0', ['GHSA-rgwj-5xj2-c3m3']],
  ['mysql2', '<= 3.24.6', ['GHSA-f763-mv98-7rv9']],
  ['nanoid', '< 3.3.16', ['GHSA-28wg-ghj8-5hjv']],
  ['nanoid', '< 3.3.18', ['GHSA-2v37-7h3g-55p8']],
  [
    'next',
    '>= 16.0.0, < 16.3.8',
    [
      'GHSA-39w2-rjm5-chcv',
      'GHSA-4jqv-mc3x-m676',
      'GHSA-cjq9-62q9-8jv4',
      'GHSA-f87g-xv8r-7p7x',
      'GHSA-mcj8-r9mp-w47p',
    ],
  ],
  [
    'next',
    '>= 16.0.0, <= 16.4.0',
    ['GHSA-2464-fhr4-w9xw', 'GHSA-673q-mjm6-r5xr', 'GHSA-p3m5-59mp-jv5r'],
  ],
  ['next', '>= 16.2.0, < 16.3.6', ['GHSA-vcvr-r3jv-pc5j']],
  ['next', '>= 16.3.0, < 16.3.8', ['GHSA-3w37-wq28-93x7', 'GHSA-h694-7cp9-m8p3']],
  ['picomatch', '< 2.3.2', ['GHSA-3v7f-55p6-f55p', 'GHSA-c2c7-rcm5-vvqj']],
  ['piscina', '< 4.9.4', ['GHSA-67c8-pqhq-4rmx']],
  ['postcss', '<= 8.5.17', ['GHSA-r28c-9q8g-f849']],
  ['postcss', '<= 8.5.22', ['GHSA-fxqj-rqcc-2cmp']],
  [
    'probe-image-size',
    '<= 7.4.0',
    ['GHSA-gvwc-5hr5-44p8', 'GHSA-7pqp-3q23-mwr8', 'GHSA-5v8x-rm7w-m4c7'],
  ],
  ['proxy-addr', '>= 1.1.0, < 2.0.8', ['GHSA-jqcg-44mw-7w3h']],
  ['qs', '>= 2.2.5, < 6.16.0', ['GHSA-4mjr-xmp4-gh2g']],
  ['qs', '>= 6.7.0, <= 6.14.1', ['GHSA-w7fw-mjwx-w883']],
  ['qs', '>= 6.7.0, <= 6.16.0', ['GHSA-6pq8-jhm2-2vcw']],
  ['qs', '>= 6.11.1, <= 6.15.1', ['GHSA-q8mj-m7cp-5q26']],
  ['qs', '>= 6.14.2, <= 6.15.3', ['GHSA-x5fp-wj9c-mxmx']],
  ['semver', '>= 7.0.0, < 7.8.6', ['GHSA-rfgr-cjwv-66j6']],
  ['sharp', '< 0.35.5', ['GHSA-wq5f-xc86-pv6w']],
  ['socket.io-parser', '>= 4.0.0, < 4.2.7', ['GHSA-2m8v-j782-fhvr']],
  ['source-map-js', '>= 1.0.0, < 1.2.2', ['GHSA-68fv-2mgg-jv7q']],
  ['storybook', '>= 10.0.0, < 10.6.2', ['GHSA-f2ph-cmg5-wxc8', 'GHSA-px85-f4q5-jh77']],
  ['terser', '>= 5.0.0, < 5.51.3', ['GHSA-6jpm-p5cq-9q44']],
  [
    'undici',
    '>= 8.0.0, < 8.10.2',
    [
      'GHSA-2gqq-gqf2-x968',
      'GHSA-2jfj-6hjv-fm6j',
      'GHSA-3xpg-4rpp-hhhm',
      'GHSA-8436-99hf-9mmv',
      'GHSA-pmjh-fq2x-6v4x',
      'GHSA-r53p-7pc4-xj5r',
      'GHSA-rfgv-xxqx-mfg5',
      'GHSA-rx4f-c7p8-82vq',
      'GHSA-w293-vg96-wgc3',
    ],
  ],
  [
    'undici',
    '>= 8.0.0, < 8.12.2',
    [
      'GHSA-2m5v-pch6-74hx',
      'GHSA-4qv8-2p9j-2685',
      'GHSA-4w7w-5xrc-9h26',
      'GHSA-55wc-3pg8-jfw6',
      'GHSA-9fm3-97px-rjf6',
      'GHSA-f72v-6w45-q472',
      'GHSA-qrxm-fqhp-jwvm',
      'GHSA-xjj6-f33q-929c',
    ],
  ],
  ['undici', '>= 8.1.0, < 8.10.2', ['GHSA-3wwx-pv8p-q78v']],
  ['undici', '>= 8.10.0, < 8.10.2', ['GHSA-vp8m-p9jh-q5pm']],
  ['valibot', '<= 1.4.1', ['GHSA-5qjj-4xww-7phc']],
  [
    'vite',
    '>= 8.2.0, <= 8.2.3',
    [
      'GHSA-587h-7wmj-h5pm',
      'GHSA-698v-4r3x-3vcv',
      'GHSA-9jrq-w75r-8gcw',
      'GHSA-r825-w8mm-5pxw',
      'GHSA-rq7h-c2jc-7f22',
      'GHSA-vfpm-58rq-9qcg',
    ],
  ],
  ['ws', '>= 8.0.0, < 8.21.0', ['GHSA-96hv-2xvq-fx4p']],
  ['ws', '>= 8.0.0, < 8.23.0', ['GHSA-37g9-w4hg-h9qr']],
  ['ws', '>= 8.0.0, < 8.23.2', ['GHSA-rx28-c24h-x234', 'GHSA-w7p6-25gg-jppr']],
  ['ws', '>= 8.0.0, < 8.23.4', ['GHSA-25qv-j4h4-x525', 'GHSA-8862-65x6-997w']],
  ['yaml', '>= 2.0.0, < 2.8.3', ['GHSA-48c2-rrv3-qjmp']],
  ['zod', '< 4.6.6', ['GHSA-mrhx-c7xc-m3w5']],
];

// A GitHub advisory range: comma-separated `<operator> <version>` constraints that all hold.
function inAdvisoryRange(version, range) {
  return range.split(',').every((constraint) => {
    const match = /^\s*(<=|>=|<|>|=)\s*(\S+)\s*$/u.exec(constraint);
    assert.ok(match, `unparsed advisory range: ${range}`);
    const order = compareVersions(version, match[2]);
    return {
      '<': order < 0,
      '<=': order <= 0,
      '>': order > 0,
      '>=': order >= 0,
      '=': order === 0,
    }[match[1]];
  });
}

test('advisory ranges read the GitHub constraint forms', () => {
  assert.equal(inAdvisoryRange('1.1.20', '< 1.1.21'), true);
  assert.equal(inAdvisoryRange('1.1.21', '< 1.1.21'), false);
  assert.equal(inAdvisoryRange('4.0.0', '>= 4.0.0, <= 4.17.23'), true);
  assert.equal(inAdvisoryRange('4.17.23', '>= 4.0.0, <= 4.17.23'), true);
  assert.equal(inAdvisoryRange('4.17.24', '>= 4.0.0, <= 4.17.23'), false);
  assert.equal(inAdvisoryRange('3.9.9', '>= 4.0.0, <= 4.17.23'), false);
  assert.equal(inAdvisoryRange('2.0.1', '> 2.0.0'), true);
  assert.equal(inAdvisoryRange('2.0.0', '> 2.0.0'), false);
  assert.equal(inAdvisoryRange('3.1.6', '= 3.1.6'), true);
  assert.equal(inAdvisoryRange('3.1.7', '= 3.1.6'), false);
  assert.equal(inAdvisoryRange('5.0.0-rc.1', '>= 5.0.0-rc.2, < 5.0.3'), false);
  assert.equal(inAdvisoryRange('5.0.0', '>= 5.0.0-rc.2, < 5.0.3'), true);
  assert.throws(() => inAdvisoryRange('1.0.0', '~1.0.0'), /unparsed advisory range/u);
});

test('retained security overrides and resolved lock entries keep the known vulnerable versions out', () => {
  const workspace = readFileSync(resolve(process.cwd(), 'pnpm-workspace.yaml'), 'utf8');
  const lockfile = readFileSync(resolve(process.cwd(), 'pnpm-lock.yaml'), 'utf8');

  // Renovate raises these overrides and resolutions, so the remediated version is a floor (dependency-health contract).
  assert.deepEqual(
    findMinimumVersionViolations({
      workspace,
      lockfile,
      minimumWorkspaceOverrides: {
        // The Storybook docgen plugin 0.7 (^13.0.1) and the Sentry bundler plugins (^14.0.6) admit no
        // glob 15; 15.0.14 carries the GHSA-w4g8-mp59-hhc3 and GHSA-ph72-6qx5-m2gq fixes.
        '@joshwooding/vite-plugin-react-docgen-typescript>glob': '15.0.14',
        '@sentry/bundler-plugins>glob': '15.0.14',
        // @prisma/config pins effect exactly; 3.22.1 carries the GHSA-7589-6fvf-x4pw fix.
        '@prisma/config>effect': '3.22.1',
        // @swc/cli 0.8.2 declares ^9.0.3, and the Nest CLI and Nx pin 11.0.10 and 11.0.8 exactly. 11.0.25
        // carries the GHSA-p9q2-3w37-w9wr fix and the earlier 11.x fixes.
        '@nestjs/cli>minimatch': '11.0.25',
        '@swc/cli>minimatch': '11.0.25',
        'nx>minimatch': '11.0.25',
        // prisma 7.10.1 pins mysql2 3.24.4 exactly; 3.25.0 carries the GHSA-f763-mv98-7rv9 fix.
        'prisma>mysql2': '3.25.0',
        // 8.5.28 is the repository floor, not an advisory fix: the newest PostCSS advisory
        // (GHSA-fxqj-rqcc-2cmp) is fixed in 8.5.23, the version Next pins.
        postcss: '8.5.28',
      },
      minimumLockResolutions: {
        // NodeAdapter's forwarded-address parser; 5.1.1 carries the IPv4-mapped subnet fix
        // that proxy-addr 2.0.8 shipped for GHSA-jqcg-44mw-7w3h.
        '@fastify/proxy-addr': '5.1.1',
        '@humanfs/node': '0.16.8',
        '@vitest/mocker': '5.0.3',
        'baseline-browser-mapping': '2.11.18',
        // ESLint, execa and prisma > @prisma/dev > foreground-child all declare ^7.0.x; 7.1.0 carries the
        // GHSA-ghv9-86vm-4v8m fix.
        'cross-spawn': '7.1.0',
        effect: '3.22.1',
        // socket.io 4.8.4 declares ~6.6.0; 6.6.12 carries the GHSA-v775-f652-7rv6 fix.
        'engine.io': '6.6.12',
        'fast-uri': '3.1.9',
        // The two glob overrides above resolve every glob in the graph.
        glob: '15.0.14',
        // js-yaml has a conditional floor below: ESLint 10 dropped @eslint/eslintrc, its only parent.
        multer: '2.5.0',
        mysql2: '3.24.3',
        next: '16.4.1',
        piscina: '4.9.4',
        // @nestjs/platform-node pins qs itself with no workspace override; 6.16.1 carries the
        // GHSA-6pq8-jhm2-2vcw fix.
        qs: '6.16.1',
        sharp: '0.35.5',
        'source-map-js': '1.2.2',
        // engine.io, engine.io-client and socket.io-adapter declare ^8.23.0; 8.23.4 carries the
        // GHSA-8862-65x6-997w and GHSA-25qv-j4h4-x525 fixes.
        ws: '8.23.4',
      },
    }),
    [],
  );

  // undici keeps a floor per major line: jsdom resolves 8.x and nx pins 7.30.1 exactly. The advisories behind the 8.12.2
  // floor (GHSA-4w7w-5xrc-9h26, GHSA-2m5v-pch6-74hx and the rest published 2026-10-23..27) list 7.30.1 as the 7.x fix,
  // so a resolution below its line's floor or on another major line fails.
  const undiciFloors = { 7: '7.30.1', 8: '8.12.2' };
  const undiciVersions = lockResolutionVersions(lockfile, 'undici');
  assert.ok(undiciVersions.length > 0, 'missing lock resolution: undici');
  assert.deepEqual(
    undiciVersions.flatMap((version) => {
      const floor = undiciFloors[version.split('.')[0]];
      return floor
        ? findMinimumVersionViolations({
            lockfile: `  undici@${version}:\n`,
            minimumLockResolutions: { undici: floor },
          })
        : [`undici@${version} is on a major line without a floor`];
    }),
    [],
  );

  // ESLint 10 dropped @eslint/eslintrc, the only parent that resolved js-yaml, so the graph has no
  // js-yaml line left. A parent that brings it back must still resolve the patched 4.3.2 or newer.
  assert.deepEqual(
    findMinimumVersionViolations({
      lockfile,
      minimumLockResolutions: { 'js-yaml': '4.3.2' },
    }).filter((finding) => finding !== 'missing lock resolution: js-yaml'),
    [],
  );

  for (const removedSelector of [
    "'@babel/core':",
    "'@nestjs/platform-express>multer':",
    "'@nestjs/platform-node>qs':",
    "'@prisma/config>deepmerge-ts':",
    "'brace-expansion@<2.0.0':",
    "'brace-expansion@>=5.0.0 <6.0.0':",
    "'engine.io>ws':",
    "'express>body-parser':",
    'fast-uri:',
    'flatted:',
    'form-data:',
    'js-yaml:',
    'lodash:',
    "'nanoid@<4.0.0':",
    "'picomatch@<3.0.0':",
    "'socket.io>socket.io-parser':",
    "'socket.io-adapter>ws':",
    'qs:',
    'yaml:',
  ]) {
    assert.doesNotMatch(workspace, new RegExp(escapeRegExp(removedSelector), 'u'));
  }

  assert.deepEqual(
    ADVISORY_RANGES.flatMap(([name, range, advisories]) =>
      lockResolutionVersions(lockfile, name)
        .filter((version) => inAdvisoryRange(version, range))
        .map((version) => `${name}@${version} is inside ${range} (${advisories.join(', ')})`),
    ),
    [],
  );
});

test('residual no-fix and retained-override exceptions stay evidence-backed', () => {
  for (const packageName of [
    '@humanfs/node',
    'baseline-browser-mapping',
    'effect',
    'glob',
    'js-yaml',
    'minimatch',
    'mysql2',
    'next',
    'postcss',
    'sharp',
    'ws',
  ]) {
    const item = classification.packages.find(({ name }) => name === packageName);
    assert.ok(item, `missing classification: ${packageName}`);
    assert.equal(typeof item.mitigation, 'string');
    assert.equal(typeof item.revisit, 'string');
  }
});
