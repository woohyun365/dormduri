import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const manifest = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const expectedVersion = manifest.packageManager?.match(/^pnpm@(\d+\.\d+\.\d+)$/u)?.[1];

// Renovate's pnpm-package-manager group moves the root packageManager and these setup inputs on one branch.
// The Docker images install the root packageManager themselves, so they carry no version to compare.
// Every workflow or local action that uses pnpm/action-setup carries the input; the CI profile jobs set up pnpm through
// the shared workspace action.
function pnpmSetupPaths() {
  const workflows = readdirSync(resolve('.github/workflows'))
    .filter((name) => /\.ya?ml$/u.test(name))
    .map((name) => `.github/workflows/${name}`);
  const actions = readdirSync(resolve('.github/actions'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `.github/actions/${entry.name}/action.yml`)
    .filter((path) => existsSync(resolve(path)));
  return [...workflows, ...actions]
    .filter((path) => readFileSync(resolve(path), 'utf8').includes('uses: pnpm/action-setup@'))
    .sort();
}

test('CI pnpm setup references match the exact root pnpm version', () => {
  assert.ok(expectedVersion, 'root packageManager must pin an exact pnpm version');
  const paths = pnpmSetupPaths();
  assert.ok(
    paths.includes('.github/actions/setup-workspace/action.yml'),
    'the shared workspace action must set up pnpm',
  );
  for (const path of paths) {
    const source = readFileSync(resolve(path), 'utf8');
    const versions = [...source.matchAll(/version:\s*(\d+\.\d+\.\d+)/gu)].map((match) => match[1]);
    assert.ok(versions.length > 0, `${path} must contain an active pnpm setup reference`);
    assert.deepEqual([...new Set(versions)], [expectedVersion], `${path} pnpm version drifted`);
  }
});

test('the Docker images install pnpm from the root packageManager', () => {
  const installCommand = `npm install --global "$(node -p "require('./package.json').packageManager")"`;
  for (const path of ['infra/deploy/api/Dockerfile', 'infra/deploy/web/Dockerfile']) {
    const source = readFileSync(resolve(path), 'utf8');
    assert.ok(source.includes(installCommand), `${path} must install the root packageManager`);
    assert.doesNotMatch(source, /pnpm@\d|corepack/iu, `${path} must not pin pnpm separately`);
  }
});
