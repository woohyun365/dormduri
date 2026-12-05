import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test } from 'vitest';

import {
  assertReusableImages,
  cleanupRehearsal,
  keepRunImages,
  removeRunImages,
  runImageReferences,
} from './cleanup.mjs';
import { verifyResourceBudget } from './resource-budget.mjs';
import {
  createRuntimeSecrets,
  resolveDatabaseUrls,
  writeApiRuntimeInputs,
} from './runtime-inputs.mjs';

const assertGate = (condition, message) => assert.ok(condition, message);

test('runtime inputs create separate host and container database boundaries', () => {
  const secrets = createRuntimeSecrets();
  const urls = resolveDatabaseUrls({
    databaseMode: 'local',
    ports: { postgres: 55432 },
    secrets,
    environment: {},
    assert: assertGate,
  });

  assert.match(urls.host.runtime, /127\.0\.0\.1:55432/u);
  assert.match(urls.container.runtime, /postgres:5432/u);
  assert.notEqual(secrets.runtimePassword, secrets.migrationPassword);
});

test('external database inputs require disposable approval and reject production-looking URLs', () => {
  const environment = {
    FULL_STACK_REHEARSAL_EXTERNAL_DB_CLASSIFICATION: 'disposable-test',
    FULL_STACK_REHEARSAL_EXTERNAL_DB_APPROVAL: 'I_ACKNOWLEDGE_DESTRUCTIVE_TEST_DB',
    FULL_STACK_REHEARSAL_EXTERNAL_MIGRATION_DATABASE_URL: 'postgresql://test/migration',
    FULL_STACK_REHEARSAL_EXTERNAL_RUNTIME_DATABASE_URL: 'postgresql://test/runtime',
    FULL_STACK_REHEARSAL_EXTERNAL_RETENTION_DATABASE_URL: 'postgresql://test/retention',
    FULL_STACK_REHEARSAL_EXTERNAL_DISCLOSURE_DATABASE_URL: 'postgresql://test/production',
  };

  assert.throws(
    () =>
      resolveDatabaseUrls({
        databaseMode: 'external',
        ports: {},
        secrets: {},
        environment,
        assert: assertGate,
      }),
    /looks like a production database/u,
  );
});

test('resource budget separates product limits from the local database allowance', () => {
  const memory = (value) => ({
    deploy: { resources: { limits: { memory: value * 1024 * 1024 } } },
  });
  const apiConfig = { services: { api: memory(1408), nginx: memory(128), postgres: memory(512) } };
  const webConfig = {
    services: {
      web: memory(512),
      prometheus: memory(256),
      loki: memory(192),
      alloy: memory(160),
      alertmanager: memory(0),
      grafana: memory(320),
    },
  };
  const scenarios = [];

  const result = verifyResourceBudget({
    apiConfig,
    webConfig,
    databaseMode: 'local',
    productEnvelopeMiB: 4096,
    localDatabaseAllowanceMiB: 512,
    expectedProductContainerLimitMiB: 2976,
    engineMemoryMiB: 4608,
    assert: assertGate,
    recordScenario: (...scenario) => scenarios.push(scenario),
  });

  assert.deepEqual(result, {
    productLimitMiB: 2976,
    databaseLimitMiB: 512,
    engineHeadroomMiB: 1120,
  });
  assert.deepEqual(
    scenarios.map(([name]) => name),
    ['product-resource-budget'],
  );
});

test('cleanup repeats the same boundary and records idempotent completion', () => {
  const evidence = {
    cleanup: { attempted: false, firstPass: false, secondPass: false, resourcesRemaining: null },
  };
  let downCalls = 0;
  let networkCalls = 0;
  let inspections = 0;
  const scenarios = [];

  cleanupRehearsal({
    evidence,
    keepRunning: false,
    apiComposeArguments: ['compose', '-p', 'api'],
    webComposeArguments: ['compose', '-p', 'web'],
    safeComposeDown: () => {
      downCalls += 1;
    },
    cleanupNetworks: () => {
      networkCalls += 1;
    },
    noProjectResourcesRemain: () => {
      inspections += 1;
      return true;
    },
    countProjectResources: () => 0,
    recordScenario: (...scenario) => scenarios.push(scenario),
  });

  assert.equal(downCalls, 4);
  assert.equal(networkCalls, 2);
  assert.equal(inspections, 2);
  assert.equal(evidence.cleanup.secondPass, true);
  assert.equal(scenarios[0]?.[0], 'cleanup-idempotency');
});

const runImages = ['dormduri-api:full-stack-r1', 'dormduri-web:full-stack-r1'];
const composeConfigs = (apiImage, webImage) => ({
  apiConfig: { services: { api: { image: apiImage } } },
  webConfig: { services: { web: { image: webImage } } },
});

test('run image references come from the rendered configs and must carry this run tag', () => {
  assert.deepEqual(runImageReferences({ ...composeConfigs(...runImages), runId: 'r1' }), runImages);
  assert.throws(
    () =>
      runImageReferences({
        ...composeConfigs('dormduri-api:full-stack-r1', 'dormduri-web:local-rehearsal'),
        runId: 'r1',
      }),
    /not tagged for this run/u,
  );
  assert.throws(
    () => runImageReferences({ apiConfig: {}, webConfig: {}, runId: 'r1' }),
    /missing/u,
  );
});

test('cleanup removes only the two run images after compose down and records each outcome', () => {
  const evidence = { cleanup: {} };
  const order = [];
  const existing = new Set([runImages[0], 'nginx:base', 'dormduri-web:other-run']);
  cleanupRehearsal({
    evidence,
    keepRunning: false,
    apiComposeArguments: ['compose', '-p', 'api'],
    webComposeArguments: ['compose', '-p', 'web'],
    safeComposeDown: () => order.push('down'),
    cleanupNetworks: () => {},
    noProjectResourcesRemain: () => true,
    countProjectResources: () => 0,
    recordScenario: () => {},
    runImages,
    removeImages: () =>
      removeRunImages(runImages, {
        imageExists: (image) => existing.has(image),
        removeImage: (image) => {
          order.push(`rm ${image}`);
          return existing.delete(image);
        },
      }),
  });

  assert.deepEqual(order, ['down', 'down', 'down', 'down', `rm ${runImages[0]}`]);
  assert.deepEqual(evidence.cleanup.images, {
    kept: [],
    removed: [runImages[0]],
    absent: [runImages[1]],
    failed: [],
  });
  assert.deepEqual([...existing].sort(), ['dormduri-web:other-run', 'nginx:base']);
});

test('image removal failure is recorded without failing cleanup', () => {
  assert.deepEqual(
    removeRunImages(runImages, { imageExists: () => true, removeImage: () => false }),
    { kept: [], removed: [], absent: [], failed: runImages },
  );
});

test('keep-running leaves the run images and records their exact names', () => {
  const evidence = { cleanup: {} };
  let removals = 0;
  cleanupRehearsal({
    evidence,
    keepRunning: true,
    apiComposeArguments: ['compose', '-p', 'api'],
    webComposeArguments: ['compose', '-p', 'web'],
    safeComposeDown: () => assert.fail('keep-running must not run compose down'),
    cleanupNetworks: () => {},
    noProjectResourcesRemain: () => true,
    countProjectResources: () => 0,
    recordScenario: () => {},
    runImages,
    removeImages: () => {
      removals += 1;
      return { kept: [], removed: [], absent: [], failed: [] };
    },
  });

  assert.equal(removals, 0);
  assert.deepEqual(evidence.cleanup.images.kept, runImages);
});

test('skip-build reuse requires both images of a kept run', () => {
  assert.doesNotThrow(() => assertReusableImages(runImages, { imageExists: () => true }));
  assert.throws(
    () => assertReusableImages(runImages, { imageExists: (image) => image === runImages[0] }),
    /FULL_STACK_REHEARSAL_KEEP=1[\s\S]*missing dormduri-web:full-stack-r1/u,
  );
});

test('a failed skip-build reuse check keeps the kept image that is still there', () => {
  const present = new Set([runImages[0]]);
  assert.deepEqual(keepRunImages(runImages, { imageExists: (image) => present.has(image) }), {
    kept: [runImages[0]],
    removed: [],
    absent: [runImages[1]],
    failed: [],
  });
});

test('legacy runtime file disables forwarding trust without changing its DB URLs', () => {
  const directory = mkdtempSync(resolve(tmpdir(), 'dormduri-full-stack-inputs-'));
  try {
    const secrets = createRuntimeSecrets();
    const urls = resolveDatabaseUrls({
      databaseMode: 'local',
      ports: { postgres: 55432 },
      secrets,
      environment: {},
      assert: assertGate,
    });
    const runtimeEnvPath = resolve(directory, 'runtime.env');
    writeApiRuntimeInputs({
      runtimeEnvPath,
      metricsTokenPath: resolve(directory, 'metrics-token'),
      urls,
      secrets,
    });
    const source = readFileSync(runtimeEnvPath, 'utf8');
    assert.match(source, /^HTTP_TRUST_PROXY_HOPS=0$/mu);
    assert.match(source, /^HTTP_TRUST_PROXY_CIDRS=$/mu);
    assert.match(source, /^CHAT_REALTIME_TRUST_PROXY=false$/mu);
    assert.ok(source.includes(`DATABASE_URL=${urls.container.runtime}`));
    assert.ok(source.includes(`MIGRATION_DATABASE_URL=${urls.container.migration}`));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
