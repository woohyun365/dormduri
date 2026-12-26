import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const apiRoot = process.cwd();
const apiSourceRoot = join(apiRoot, 'src');
const profilesRoot = join(apiSourceRoot, 'user/profiles');
const accountLifecycleRoot = join(apiSourceRoot, 'user/account-lifecycle');

function walkTypeScriptFiles(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return walkTypeScriptFiles(path);
    }
    return entry.isFile() && entry.name.endsWith('.ts') ? [path] : [];
  });
}

function productionTypeScriptFiles(root: string): string[] {
  return walkTypeScriptFiles(root).filter((path) => !path.endsWith('.spec.ts'));
}

function readSource(path: string) {
  return readFileSync(path, 'utf8');
}

function apiRelativePath(path: string) {
  return relative(apiRoot, path).split(sep).join('/');
}

// Import boundaries of profiles (who may import profile internals) belong to the context graph test
// (test/architecture/contexts); this spec keeps the display identity policy ownership check.
describe('profiles product architecture boundary', () => {
  it('keeps signup and user nickname mutations on one display identity policy owner', () => {
    const accountLifecycleModuleSource = readSource(
      join(accountLifecycleRoot, 'account-lifecycle.module.ts'),
    );
    const profilesModuleSource = readSource(join(profilesRoot, 'profiles.module.ts'));
    const policyPath = join(
      profilesRoot,
      'identity/display/display-identity-nickname-policy.service.ts',
    );
    const policySource = readSource(policyPath);
    const registrationFiles = productionTypeScriptFiles(join(accountLifecycleRoot, 'registration'));
    const profileMutationFiles = [
      ...productionTypeScriptFiles(join(profilesRoot, 'current-user')),
      ...productionTypeScriptFiles(join(profilesRoot, 'identity/display')),
    ].filter((path) => path !== policyPath);
    const independentPolicyComposition = /ModerationService|parseDisplayIdentityNickname\s*}/;

    expect(accountLifecycleModuleSource).toContain('DisplayIdentityModule');
    expect(profilesModuleSource).toContain('DisplayIdentityModule');
    expect(independentPolicyComposition.test(policySource)).toBe(true);
    expect(registrationFiles.length).toBeGreaterThan(0);
    expect(profileMutationFiles.length).toBeGreaterThan(0);
    expect(
      [...registrationFiles, ...profileMutationFiles]
        .filter((path) => independentPolicyComposition.test(readSource(path)))
        .map(apiRelativePath)
        .sort(),
    ).toEqual([]);
  });
});
