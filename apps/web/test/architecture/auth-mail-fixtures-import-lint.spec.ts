import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('../..', import.meta.url));
const rule = 'import/no-restricted-paths';

// Fixture paths do not exist on disk, so the TypeScript projects cannot parse them; the rule needs only the import
// resolver (legal-seed-import-lint.spec.ts lints its fixtures the same way).
const untypedParse: Linter.Config = {
  files: ['**/*.{ts,tsx}'],
  languageOptions: { parserOptions: { projectService: false, project: null } },
};
const linter = new ESLint({ cwd: webRoot, overrideConfig: [untypedParse] });

async function errorsOf(filePath: string, source: string) {
  const [result] = await linter.lintText(`${source}\n`, {
    filePath: path.join(webRoot, filePath),
  });
  if (!result) throw new Error(`no lint result for ${filePath}`);
  return result.messages.filter((message) => message.ruleId === rule && message.severity === 2);
}

// The test-only rendered auth mails (apps/web/src/auth/test-support) stay out of production code: the API renders and
// sends the mails, and only the mail preview stories and tests read the rendered copies.
describe('test-only rendered auth mail import boundary', { timeout: 60_000 }, () => {
  it.each([
    [
      'src/auth/flows/signup/SignupPageClient.tsx',
      "import { AUTH_MAIL_FIXTURES } from '@/auth/test-support/auth-mail-fixtures';",
    ],
    [
      'src/auth/api/auth-mail.ts',
      "import { AUTH_MAIL_FIXTURES } from '../test-support/auth-mail-fixtures';",
    ],
    [
      'src/screens/auth/model/mailPreview.ts',
      "export { AUTH_MAIL_FIXTURES } from '@/auth/test-support/auth-mail-fixtures';",
    ],
    [
      'src/app/signup/page.tsx',
      "const mails = await import('@/auth/test-support/auth-mail-fixtures');",
    ],
  ])('rejects %s importing the rendered mails', async (filePath, source) => {
    expect(await errorsOf(filePath, source)).toHaveLength(1);
  });

  it.each([
    ['src/screens/auth/__stories__/mail/AuthMail.stories.tsx'],
    ['src/screens/auth/__stories__/mail/mailFrames.ts'],
    ['src/auth/test-support/auth-mail-fixtures.test.ts'],
    ['src/screens/auth/components/LoginScreen.test.tsx'],
  ])('lets the test or story file %s import them', async (filePath) => {
    expect(
      await errorsOf(
        filePath,
        "import { AUTH_MAIL_FIXTURES } from '@/auth/test-support/auth-mail-fixtures';",
      ),
    ).toEqual([]);
  });
});
