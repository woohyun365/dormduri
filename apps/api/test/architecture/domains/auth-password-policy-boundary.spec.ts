import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTH_PASSWORD_BLOCKLIST_REFERENCE,
  validateAuthPasswordBlocklistReference,
} from '../../../src/auth/credentials/password-policy/password-blocklist.reference.js';
import { authPasswordBlocklistSize } from '../../../src/auth/credentials/password-policy/password-blocklist.lookup.js';
import { importedPaths, readManifest } from '../contexts/context-graph.support.js';

const passwordPolicyPath = 'src/auth/credentials/password-policy';
const passwordPolicyRoot = join(process.cwd(), passwordPolicyPath);
const manifest = readManifest(process.cwd());

function moderationImports(file: string, source: string) {
  return importedPaths(manifest, `${passwordPolicyPath}/${file}`, source).filter((path) =>
    path.startsWith('src/moderation/'),
  );
}

describe('auth password policy boundary', () => {
  it('reference와 in-memory exact lookup의 개수·형식이 일치한다', () => {
    expect(() => validateAuthPasswordBlocklistReference()).not.toThrow();
    expect(authPasswordBlocklistSize()).toBe(AUTH_PASSWORD_BLOCKLIST_REFERENCE.length);
    expect(new Set(AUTH_PASSWORD_BLOCKLIST_REFERENCE).size).toBe(
      AUTH_PASSWORD_BLOCKLIST_REFERENCE.length,
    );
  });

  it('private password policy는 public-text moderation과 logging dependency를 사용하지 않는다', () => {
    const sources = [
      'auth-password-policy.service.ts',
      'password-blocklist.lookup.ts',
      'auth-password-structure.policy.ts',
    ].map((file) => ({ file, source: readFileSync(join(passwordPolicyRoot, file), 'utf8') }));
    const combinedSource = sources.map(({ source }) => source).join('\n');

    expect(sources.flatMap(({ file, source }) => moderationImports(file, source))).toEqual([]);
    expect(combinedSource).not.toContain('ModerationService');
    expect(combinedSource).not.toContain('Logger');
    expect(combinedSource).not.toContain('console.');
  });

  it.each([
    "import { ModerationModule } from '#moderation/moderation.module.js';",
    "import { ModerationModule } from '../../../moderation/moderation.module.js';",
  ])('금칙어 code import를 적는 방법과 상관없이 찾는다: %s', (source) => {
    expect(moderationImports('auth-password-policy.service.ts', source)).toEqual([
      'src/moderation/moderation.module.js',
    ]);
  });
});
