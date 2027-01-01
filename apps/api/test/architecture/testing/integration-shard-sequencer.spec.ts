import { describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { ViteUserConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification, type Vitest } from 'vitest/node';

import {
  IntegrationShardSequencer,
  buildIntegrationShardDurations,
  parseIntegrationShardLog,
  readIntegrationShardDurations,
  staleIntegrationShardEntries,
} from '../../setup/integration-shard-sequencer.js';
import integrationConfig from '../../../vitest.config.integration.js';

const apiRoot = process.cwd();

function walkFiles(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);

    if (entry.isDirectory()) {
      return walkFiles(path);
    }

    return entry.isFile() ? [path] : [];
  });
}

function integrationSpecPaths() {
  return walkFiles(join(apiRoot, 'test', 'integration'))
    .map((path) => relative(apiRoot, path).split(sep).join('/'))
    .filter((path) => path.endsWith('.integration.spec.ts'))
    .sort();
}

function context(index: number, count: number) {
  return { config: { root: apiRoot, shard: { index, count } } } as unknown as Vitest;
}

function specs(paths: readonly string[]) {
  return paths.map((path) => ({ moduleId: join(apiRoot, path) }) as unknown as TestSpecification);
}

function paths(files: readonly TestSpecification[]) {
  return files.map((file) => relative(apiRoot, file.moduleId).split(sep).join('/'));
}

async function shardPaths(
  sequencer: (index: number) => BaseSequencer,
  files: readonly string[],
  count: number,
) {
  const shards: string[][] = [];
  for (let index = 1; index <= count; index += 1) {
    shards.push(paths(await sequencer(index).shard(specs(files))));
  }
  return shards;
}

function expectEachFileOnce(shards: readonly string[][], files: readonly string[]) {
  const assigned = shards.flat();
  expect(new Set(assigned).size).toBe(assigned.length);
  expect([...assigned].sort()).toEqual([...files].sort());
}

function shardLoads(shards: readonly string[][], durations: Readonly<Record<string, number>>) {
  return shards.map((shard) => shard.reduce((sum, path) => sum + (durations[path] ?? 0), 0));
}

// A long file and several short ones, like the database role grant spec next to the lifecycle specs.
const fixtureDurations: Record<string, number> = {
  'test/integration/a/long.integration.spec.ts': 80_000,
  'test/integration/b/one.integration.spec.ts': 14_000,
  'test/integration/b/two.integration.spec.ts': 12_000,
  'test/integration/c/three.integration.spec.ts': 10_000,
  'test/integration/c/four.integration.spec.ts': 9_000,
  'test/integration/d/five.integration.spec.ts': 8_000,
  'test/integration/d/six.integration.spec.ts': 7_000,
  'test/integration/e/seven.integration.spec.ts': 6_000,
  'test/integration/e/eight.integration.spec.ts': 5_000,
  'test/integration/f/nine.integration.spec.ts': 4_000,
  'test/integration/f/ten.integration.spec.ts': 3_000,
};
const fixtureFiles = Object.keys(fixtureDurations);

describe('API integration shard sequencer', () => {
  it('is the sequencer the integration config shards with', () => {
    const config: ViteUserConfig = integrationConfig;
    expect(config.test?.sequence?.sequencer).toBe(IntegrationShardSequencer);
  });

  it('assigns every integration spec to exactly one shard with the committed duration table', async () => {
    const files = integrationSpecPaths();
    expect(files.length).toBeGreaterThan(1);

    for (const count of [2, 3]) {
      const shards = await shardPaths(
        (index) => new IntegrationShardSequencer(context(index, count)),
        files,
        count,
      );
      expectEachFileOnce(shards, files);
      for (const shard of shards) expect(shard.length).toBeGreaterThan(0);
    }
  });

  it('keeps the committed duration table to integration specs that exist', () => {
    const durations = readIntegrationShardDurations(apiRoot);
    const files = integrationSpecPaths();

    expect(Object.keys(durations).length).toBeGreaterThan(0);
    expect(staleIntegrationShardEntries(durations, files)).toEqual([]);
    for (const value of Object.values(durations)) {
      expect(Number.isInteger(value) && value > 0).toBe(true);
    }
  });

  it('rejects a table entry whose spec no longer exists', () => {
    expect(
      staleIntegrationShardEntries(
        { ...fixtureDurations, 'test/integration/gone/removed.integration.spec.ts': 1_000 },
        fixtureFiles,
      ),
    ).toEqual(['test/integration/gone/removed.integration.spec.ts']);
  });

  it('balances the shards by duration more evenly than the default path hash', async () => {
    const balanced = await shardPaths(
      (index) => new IntegrationShardSequencer(context(index, 2), fixtureDurations),
      fixtureFiles,
      2,
    );
    const hashed = await shardPaths(
      (index) => new BaseSequencer(context(index, 2)),
      fixtureFiles,
      2,
    );

    expectEachFileOnce(balanced, fixtureFiles);
    const spread = (loads: readonly number[]) => Math.max(...loads) - Math.min(...loads);
    expect(spread(shardLoads(balanced, fixtureDurations))).toBeLessThan(
      spread(shardLoads(hashed, fixtureDurations)),
    );
  });

  it('leaves the specs missing from the table to the default path-hash assignment', async () => {
    const unlisted = [
      'test/integration/new/first.integration.spec.ts',
      'test/integration/new/second.integration.spec.ts',
      'test/integration/new/third.integration.spec.ts',
    ];
    const files = [...fixtureFiles, ...unlisted];
    // The line that names the missing specs is what the next test checks; printed here it would name specs that do not
    // exist in the CI log.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const shards = await shardPaths(
        (index) => new IntegrationShardSequencer(context(index, 2), fixtureDurations),
        files,
        2,
      );
      const hashed = await shardPaths((index) => new BaseSequencer(context(index, 2)), unlisted, 2);

      expectEachFileOnce(shards, files);
      for (const [index, shard] of shards.entries()) {
        expect(shard.filter((path) => unlisted.includes(path))).toEqual(hashed[index]);
      }
    } finally {
      warn.mockRestore();
    }
  });

  it('names the specs missing from the table in one line and stays quiet when the table lists every spec', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const sequencer = new IntegrationShardSequencer(context(1, 2), fixtureDurations);
      await sequencer.shard(specs(fixtureFiles));
      expect(warn).not.toHaveBeenCalled();

      await sequencer.shard(
        specs([
          'test/integration/new/second.integration.spec.ts',
          ...fixtureFiles,
          'test/integration/new/first.integration.spec.ts',
        ]),
      );
      expect(warn.mock.calls).toEqual([
        [
          'integration shard durations: 2 specs not in test/setup/integration-shard-durations.json: ' +
            'test/integration/new/first.integration.spec.ts, test/integration/new/second.integration.spec.ts',
        ],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('assigns the same shards whatever the order of the collected files', async () => {
    const forward = await shardPaths(
      (index) => new IntegrationShardSequencer(context(index, 2), fixtureDurations),
      fixtureFiles,
      2,
    );
    const reversed = await shardPaths(
      (index) => new IntegrationShardSequencer(context(index, 2), fixtureDurations),
      [...fixtureFiles].reverse(),
      2,
    );

    expect(reversed.map((shard) => [...shard].sort())).toEqual(
      forward.map((shard) => [...shard].sort()),
    );
  });

  it('builds the table from the per-file lines of CI shard job logs, taking the median', () => {
    const escape = String.fromCharCode(27);
    const prefix =
      'API validation / API integration shard (1-of-2)\tUNKNOWN STEP\t2026-12-02T01:40:41.6715591Z ';
    const log = (long: number, short: number) =>
      [
        `${prefix} ${escape}[32m✓${escape}[39m test/integration/a/long.integration.spec.ts ${escape}[2m(${escape}[22m${escape}[2m20 tests${escape}[22m${escape}[2m)${escape}[22m${escape}[33m ${long}${escape}[2mms${escape}[22m${escape}[39m`,
        `${prefix}  ✓ test/integration/b/one.integration.spec.ts (1 test) ${short}ms`,
        `${prefix}    ✓ keeps one transaction 2500ms`,
        `${prefix}  ❯ test/integration/b/failed.integration.spec.ts (2 tests | 1 failed) 900ms`,
        `${prefix}  Test Files  2 passed (2)`,
      ].join('\n');

    expect(Object.fromEntries(parseIntegrationShardLog(log(63_298, 4_265)))).toEqual({
      'test/integration/a/long.integration.spec.ts': 63_298,
      'test/integration/b/one.integration.spec.ts': 4_265,
    });
    expect(
      buildIntegrationShardDurations([log(60_000, 4_000), log(80_049, 9_000), log(70_000, 5_000)]),
    ).toEqual({
      'test/integration/a/long.integration.spec.ts': 70_000,
      'test/integration/b/one.integration.spec.ts': 5_000,
    });
  });
});
