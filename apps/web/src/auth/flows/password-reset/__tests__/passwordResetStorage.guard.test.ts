import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// The code, the new password and the proof of the code check never reach browser storage or the address
// (src/auth/README.md, Security and accessibility invariants). This reads the product files of the reset and of the
// account's email-code password change, which shares the code step: the controllers, the code step's hook, the screens
// and their models.
const webSrc = join(process.cwd(), 'src');
const passwordResetFiles =
  /^(?:auth\/flows\/(?:password-reset|account-password)\/|auth\/hooks\/use(?:EmailCode|SubmitWait)|screens\/auth\/components\/(?:passwordReset\/|EmailCodeForms)|screens\/account\/(?:components\/PasswordChangeScreen|model\/passwordChange)|screens\/ui\/form\/(?:NewPasswordFields|EmailCodeForm)|screens\/auth\/model\/passwordReset|screens\/ui\/model\/(?:emailCode|submitResult))/;
const storageWrites = [
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bdocument\.cookie\b/,
  /\bhistory\.(?:push|replace)State\b/,
];

function offendersIn(source: string): string[] {
  return storageWrites.filter((pattern) => pattern.test(source)).map(({ source: rule }) => rule);
}

const files = readdirSync(webSrc, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
  .map((entry) => relative(webSrc, join(entry.parentPath, entry.name)).split('\\').join('/'))
  .filter((file) => passwordResetFiles.test(file) && !/\.test\.tsx?$/.test(file));

describe('password reset storage guard', () => {
  it('reads the controller, the screens and their models', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'auth/flows/password-reset/PasswordResetPageClient.tsx',
        'auth/flows/password-reset/steps/PasswordStep.tsx',
        'auth/hooks/useEmailCode.ts',
        'screens/auth/components/passwordReset/NewPasswordStep.tsx',
        'screens/auth/components/EmailCodeForms.tsx',
        'screens/auth/model/passwordResetFailure.ts',
        'screens/ui/form/EmailCodeForm.tsx',
        'screens/ui/model/emailCode.ts',
        'auth/flows/account-password/AccountPasswordPageClient.tsx',
        'screens/account/components/PasswordChangeScreen.tsx',
        'screens/account/model/passwordChange.ts',
      ]),
    );
  });

  it('finds a write to the storage, a cookie or the address', () => {
    expect(offendersIn("sessionStorage.setItem('code', code)")).toHaveLength(1);
    expect(
      offendersIn('document.cookie = code; window.history.pushState({ code }, "")'),
    ).toHaveLength(2);
  });

  it('keeps the code and the new password out of the storage, cookies and the address', () => {
    const offenders = files.flatMap((file) =>
      offendersIn(readFileSync(join(webSrc, file), 'utf8')).map((rule) => `${file}: ${rule}`),
    );
    expect(offenders).toEqual([]);
  });
});
