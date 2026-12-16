import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// The user host has no Node, so the API deploy document installs and checks the runtime secret bundle with python3
// (infra/user-host/api/ssm/secret_bundle.py). The Node scripts stay as the rehearsal and fixture path. Both must give the
// same pass or fail judgment on the same fixtures; the contract file owns the rules (D-AB7).
const repoRoot = resolve(import.meta.dirname, '../../..');
const contractPath = join(repoRoot, 'apps/api/docker/secret-mount.contract.json');
const nodeVerify = join(repoRoot, 'infra/user-host/api/verify-api-secret-bundle.sh');
const pythonBundle = join(repoRoot, 'infra/user-host/api/ssm/secret_bundle.py');

interface Contract {
  readonly requiredFiles: string[];
  readonly optionalFiles?: string[];
  readonly maximumFileBytes: number;
}
const contract = JSON.parse(readFileSync(contractPath, 'utf8')) as Contract;
const root = mkdtempSync(join(tmpdir(), 'dormduri-secret-parity-'));
// Installed release directories are 0500, so give the owner write access back before removing the fixtures.
const writable = (directory: string): void => {
  chmodSync(directory, 0o700);
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) writable(join(directory, entry.name));
  }
};
afterAll(() => {
  writable(root);
  rmSync(root, { recursive: true, force: true });
});

let fixtureCount = 0;
function bundle(change: (directory: string) => void = () => {}): string {
  fixtureCount += 1;
  const directory = join(root, `bundle-${fixtureCount}`);
  mkdirSync(directory, { mode: 0o700 });
  for (const name of contract.requiredFiles) {
    writeFileSync(join(directory, name), `fixture-${name}`, { mode: 0o400 });
  }
  change(directory);
  return directory;
}
const first = contract.requiredFiles[0] ?? '';
// 선택 key(API Sentry DSN, Phase D8)는 있어도 없어도 되고, 그 밖의 key는 지금처럼 거부한다.
const optional = contract.optionalFiles?.[0] ?? '';
const replace = (directory: string, name: string, write: (path: string) => void) => {
  const path = join(directory, name);
  chmodSync(path, 0o600);
  unlinkSync(path);
  write(path);
};

// A JSON bundle goes to the child's stdin from a temporary file, not through spawnSync `input`: from a forked vitest
// worker on macOS, a pipe write of the oversized bundle (about 64 KiB) sometimes left python waiting on stdin (#953).
// spawnSync blocks the worker, so the vitest test timeout cannot end a stuck child; the run timeout does, and the case
// fails instead of hanging the unit run. A timeout, a spawn failure or an end by signal is no verdict: run throws, so
// a helper that reads a non-zero status as a refusal cannot pass a case whose expected verdict is a refusal.
const RUN_TIMEOUT_MS = 10_000;
let inputCount = 0;
const spawn = (command: string, args: string[], input?: string) => {
  const options = { encoding: 'utf8', timeout: RUN_TIMEOUT_MS, killSignal: 'SIGKILL' } as const;
  if (input === undefined) return spawnSync(command, args, options);
  inputCount += 1;
  const inputPath = join(root, `stdin-${inputCount}.json`);
  writeFileSync(inputPath, input, { mode: 0o600 });
  const stdin = openSync(inputPath, 'r');
  try {
    return spawnSync(command, args, { ...options, stdio: [stdin, 'pipe', 'pipe'] });
  } finally {
    closeSync(stdin);
    rmSync(inputPath, { force: true });
  }
};
const run = (command: string, args: string[], input?: string) => {
  const result = spawn(command, args, input);
  if (result.error) throw result.error;
  if (result.status === null)
    throw new Error(`${command} ended by ${result.signal ?? 'no status'}`);
  return result;
};
const nodePasses = (directory: string) => run('sh', [nodeVerify, directory]).status === 0;
const pythonPasses = (directory: string) =>
  run('python3', ['-I', pythonBundle, 'verify', contractPath, directory]).status === 0;

const FIXTURES: ReadonlyArray<readonly [string, () => string, boolean]> = [
  ['valid 0400 bundle', () => bundle(), true],
  ['valid 0440 bundle', () => bundle((d) => chmodSync(join(d, first), 0o440)), true],
  ['missing key', () => bundle((d) => replace(d, first, () => {})), false],
  [
    'optional key present',
    () => bundle((d) => writeFileSync(join(d, optional), 'fixture-optional', { mode: 0o400 })),
    true,
  ],
  [
    'optional key present but a required key missing',
    () =>
      bundle((d) => {
        writeFileSync(join(d, optional), 'fixture-optional', { mode: 0o400 });
        replace(d, first, () => {});
      }),
    false,
  ],
  [
    'blank optional key',
    () => bundle((d) => writeFileSync(join(d, optional), ' \n', { mode: 0o400 })),
    false,
  ],
  [
    'extra key',
    () => bundle((d) => writeFileSync(join(d, 'EXTRA_KEY'), 'x', { mode: 0o400 })),
    false,
  ],
  ['mode outside the contract', () => bundle((d) => chmodSync(join(d, first), 0o644)), false],
  [
    'symlink instead of a file',
    () =>
      bundle((d) =>
        replace(d, first, (path) => {
          writeFileSync(join(root, `target-${fixtureCount}`), 'linked-value', { mode: 0o400 });
          symlinkSync(join(root, `target-${fixtureCount}`), path);
        }),
      ),
    false,
  ],
  [
    'file larger than maximumFileBytes',
    () =>
      bundle((d) =>
        replace(d, first, (path) =>
          writeFileSync(path, 'x'.repeat(contract.maximumFileBytes + 1), { mode: 0o400 }),
        ),
      ),
    false,
  ],
  [
    'blank value',
    () => bundle((d) => replace(d, first, (path) => writeFileSync(path, ' \n', { mode: 0o400 }))),
    false,
  ],
];

describe('API secret bundle checks on the host (python3) and in rehearsal (Node)', () => {
  it.each(FIXTURES)('%s: both implementations give the same judgment', (_name, make, expected) => {
    const directory = make();
    expect({ node: nodePasses(directory), python: pythonPasses(directory) }).toEqual({
      node: expected,
      python: expected,
    });
  });

  const bundleJson = (change: (value: Record<string, unknown>) => void = () => {}) => {
    const value: Record<string, unknown> = Object.fromEntries(
      contract.requiredFiles.map((name) => [name, `json-${name}`]),
    );
    change(value);
    return JSON.stringify(value);
  };
  const install = (input: string, release: string) =>
    run(
      'python3',
      ['-I', pythonBundle, 'install', contractPath, join(root, 'releases'), release],
      input,
    );

  it('installs a JSON bundle as 0400 files in a 0500 release directory that the Node check accepts', () => {
    const result = install(bundleJson(), 'release-ok');
    const directory = join(root, 'releases', 'release-ok');

    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain('json-');
    expect(readdirSync(directory).sort()).toEqual([...contract.requiredFiles].sort());
    expect((statSync(directory).mode & 0o777).toString(8)).toBe('500');
    for (const name of contract.requiredFiles) {
      expect((statSync(join(directory, name)).mode & 0o777).toString(8)).toBe('400');
    }
    expect(nodePasses(directory)).toBe(true);
  });

  it('lists the API Sentry DSN as the only optional key, apart from the required keys', () => {
    expect(contract.optionalFiles).toEqual(['SENTRY_DSN']);
    expect(contract.requiredFiles).not.toContain('SENTRY_DSN');
  });

  it('installs a JSON bundle with the optional key as one more 0400 file that the Node check accepts', () => {
    const result = install(
      bundleJson((value) => (value[optional] = 'json-optional')),
      'release-optional',
    );
    const directory = join(root, 'releases', 'release-optional');

    expect(result.status).toBe(0);
    expect(`${result.stdout}${result.stderr}`).not.toContain('json-');
    expect(readdirSync(directory).sort()).toEqual([...contract.requiredFiles, optional].sort());
    expect((statSync(join(directory, optional)).mode & 0o777).toString(8)).toBe('400');
    expect(nodePasses(directory)).toBe(true);
  });

  it.each([
    ['a missing key', (value: Record<string, unknown>) => delete value[first]],
    [
      'the optional key but a missing required key',
      (value: Record<string, unknown>) => {
        value[optional] = 'json-optional';
        delete value[first];
      },
    ],
    ['an extra key', (value: Record<string, unknown>) => (value.EXTRA_KEY = 'x')],
    ['a non-string value', (value: Record<string, unknown>) => (value[first] = 7)],
    ['a blank value', (value: Record<string, unknown>) => (value[first] = '  ')],
    [
      'an oversized value',
      (value: Record<string, unknown>) =>
        (value[first] = 'x'.repeat(contract.maximumFileBytes + 1)),
    ],
  ])('refuses a JSON bundle with %s and leaves no release behind', (_name, change) => {
    const release = `release-bad-${fixtureCount++}`;
    const result = install(bundleJson(change), release);

    expect(result.status).toBe(65);
    expect(`${result.stdout}${result.stderr}`).not.toContain('json-');
    expect(readdirSync(join(root, 'releases'))).not.toContain(release);
    expect(
      readdirSync(join(root, 'releases')).filter((name) => name.startsWith('.incoming')),
    ).toEqual([]);
  });

  it('refuses a release id that already exists or could leave the releases directory', () => {
    expect(install(bundleJson(), 'release-ok').status).toBe(65);
    expect(install(bundleJson(), '../escape').status).toBe(65);
  });

  it('extracts only the expected single key of the migration bundle as a 0400 file', () => {
    const target = join(root, 'MIGRATION_DATABASE_URL');
    const ok = run(
      'python3',
      ['-I', pythonBundle, 'extract', contractPath, 'MIGRATION_DATABASE_URL', target],
      JSON.stringify({ MIGRATION_DATABASE_URL: 'postgresql://json-migration' }),
    );
    expect(ok.status).toBe(0);
    expect((statSync(target).mode & 0o777).toString(8)).toBe('400');
    const extra = run(
      'python3',
      ['-I', pythonBundle, 'extract', contractPath, 'MIGRATION_DATABASE_URL', join(root, 'other')],
      JSON.stringify({ MIGRATION_DATABASE_URL: 'postgresql://json-migration', DATABASE_URL: 'x' }),
    );
    expect(extra.status).toBe(65);
    expect(`${extra.stdout}${extra.stderr}`).not.toContain('json-migration');
  });
});
