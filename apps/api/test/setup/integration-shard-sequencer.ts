import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { BaseSequencer, type TestSpecification, type Vitest } from 'vitest/node';

// Vitest splits the test files, not the test cases, into shards, and its default shard method sorts the files by a hash
// of their path, which ignores how long each file runs. This sequencer splits the integration files that the duration
// table lists by their CI durations instead, and leaves any file the table does not list to the default path-hash
// method, so a new spec is still assigned exactly once before the table is refreshed. A shard run names those files.
//
// Refresh the table from the job logs of CI shard runs (apps/api/test/README.md):
//   gh run view --job <API integration shard job id> --log > <file>
//   pnpm --dir apps/api test:integration:durations -- <file>...

/** The duration table, relative to the API package root (the integration config root). */
export const INTEGRATION_SHARD_DURATIONS_PATH = 'test/setup/integration-shard-durations.json';

/**
 * Added to every listed file's duration when balancing: a shard runs each file in its own fork and imports it first,
 * which the per-file duration the Vitest reporter prints leaves out (CI shard steps exceed the sum of their file
 * durations by about one second per file).
 */
export const INTEGRATION_SHARD_FILE_OVERHEAD_MS = 1_000;

const INTEGRATION_SPEC = /^test\/integration\/.+\.integration\.spec\.ts$/u;
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'gu');
// A passed file line of the Vitest default reporter: "✓ <file> (<n> tests) <duration>ms". Test lines and failed files
// do not match.
const PASSED_FILE_LINE =
  /✓ (test\/integration\/\S+\.integration\.spec\.ts) \(\d+ tests?(?: \|[^)]*)?\) +(\d+)ms/u;

export type IntegrationShardDurations = Readonly<Record<string, number>>;

export function readIntegrationShardDurations(apiRoot: string): IntegrationShardDurations {
  const table: unknown = JSON.parse(
    readFileSync(join(apiRoot, INTEGRATION_SHARD_DURATIONS_PATH), 'utf8'),
  );
  if (typeof table !== 'object' || table === null || Array.isArray(table)) {
    throw new Error(
      `${INTEGRATION_SHARD_DURATIONS_PATH} must map integration spec paths to durations`,
    );
  }
  for (const [path, duration] of Object.entries(table)) {
    if (!INTEGRATION_SPEC.test(path) || !Number.isInteger(duration) || (duration as number) <= 0) {
      throw new Error(`${INTEGRATION_SHARD_DURATIONS_PATH}: invalid entry ${path}`);
    }
  }
  return table as IntegrationShardDurations;
}

/** Table entries whose spec is no longer among the integration specs: the table check rejects them. */
export function staleIntegrationShardEntries(
  durations: IntegrationShardDurations,
  specPaths: readonly string[],
): string[] {
  const present = new Set(specPaths);
  return Object.keys(durations)
    .filter((path) => !present.has(path))
    .sort();
}

/** The duration of each passed integration file in one CI shard job log. */
export function parseIntegrationShardLog(log: string): Map<string, number> {
  const durations = new Map<string, number>();
  for (const line of log.replace(ANSI_ESCAPE, '').split('\n')) {
    const [, path, duration] = PASSED_FILE_LINE.exec(line) ?? [];
    if (path && duration) durations.set(path, Number(duration));
  }
  return durations;
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  const upper = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const lower = sorted[Math.floor((sorted.length - 1) / 2)] ?? upper;
  return (lower + upper) / 2;
}

/** The median duration of each file over the given shard job logs, rounded to 100 ms and sorted by path. */
export function buildIntegrationShardDurations(logs: readonly string[]): Record<string, number> {
  const samples = new Map<string, number[]>();
  for (const log of logs) {
    for (const [path, duration] of parseIntegrationShardLog(log)) {
      samples.set(path, [...(samples.get(path) ?? []), duration]);
    }
  }
  return Object.fromEntries(
    [...samples.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([path, values]) => [path, Math.max(100, Math.round(median(values) / 100) * 100)]),
  );
}

/**
 * Splits the listed files over `count` shards, longest first onto the shard with the smallest total (ties go to the
 * lower path and the lower shard), so every shard computes the same split. Unlisted files are returned apart.
 */
export function planIntegrationShards(
  specPaths: readonly string[],
  durations: IntegrationShardDurations,
  count: number,
): { shards: string[][]; unlisted: string[] } {
  const shards = Array.from({ length: count }, () => ({ paths: [] as string[], total: 0 }));
  const listed = specPaths.filter((path) => Object.hasOwn(durations, path));
  const cost = (path: string) => (durations[path] ?? 0) + INTEGRATION_SHARD_FILE_OVERHEAD_MS;

  for (const path of [...listed].sort(
    (left, right) => cost(right) - cost(left) || (left < right ? -1 : left > right ? 1 : 0),
  )) {
    const target = shards.reduce((lowest, shard) => (shard.total < lowest.total ? shard : lowest));
    target.paths.push(path);
    target.total += cost(path);
  }
  return {
    shards: shards.map((shard) => shard.paths),
    unlisted: specPaths.filter((path) => !Object.hasOwn(durations, path)),
  };
}

/** One line that names the specs the table does not list, or undefined when it lists them all. The run still passes. */
export function unlistedIntegrationSpecsNotice(unlisted: readonly string[]): string | undefined {
  if (unlisted.length === 0) return undefined;
  const count = `${unlisted.length} ${unlisted.length === 1 ? 'spec' : 'specs'}`;
  return `integration shard durations: ${count} not in ${INTEGRATION_SHARD_DURATIONS_PATH}: ${[...unlisted].sort().join(', ')}`;
}

export class IntegrationShardSequencer extends BaseSequencer {
  private readonly durations: IntegrationShardDurations | undefined;

  constructor(ctx: Vitest, durations?: IntegrationShardDurations) {
    super(ctx);
    this.durations = durations;
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { root, shard } = this.ctx.config;
    if (!shard) return files;

    const durations = this.durations ?? readIntegrationShardDurations(root);
    const byPath = new Map(
      files.map((file) => [relative(root, file.moduleId).split(sep).join('/'), file]),
    );
    const plan = planIntegrationShards([...byPath.keys()], durations, shard.count);
    const notice = unlistedIntegrationSpecsNotice(plan.unlisted);
    if (notice) console.warn(notice);
    const pick = (paths: readonly string[]) =>
      paths.map((path) => byPath.get(path)).filter((file) => file !== undefined);

    return [
      ...pick(plan.shards[shard.index - 1] ?? []),
      ...(await super.shard(pick(plan.unlisted))),
    ];
  }
}
