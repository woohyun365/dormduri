// Test-only (production code may not import apps/web/src/auth/test-support, eslint import/no-restricted-paths): the
// auth mails as the API renders them. The API keeps one JSON file per mail (subject, HTML and text part) in
// apps/api/src/user/auth/mail/__fixtures__ and its spec test/operations/auth-mail/auth-mail-render-fixtures.spec.ts keeps
// them equal to renderAuthMail, so the mail preview stories draw what a mail app gets without a Web renderer of their
// own. A fixture change alone selects the Web unit test, typecheck, lint and Storybook targets (nx.json
// webAuthMailFixtures). The product type program that next build checks leaves test-support out
// (tsconfig.product.json), so the Web image builds from apps/web and its workspace packages without apps/api
// (test/architecture/web-image-type-program.spec.ts).
import legalRevisionNotice from '../../../../api/src/user/auth/mail/__fixtures__/legal-revision-notice.json';
import passwordChangeVerification from '../../../../api/src/user/auth/mail/__fixtures__/password-change-verification.json';
import passwordChanged from '../../../../api/src/user/auth/mail/__fixtures__/password-changed.json';
import passwordResetVerification from '../../../../api/src/user/auth/mail/__fixtures__/password-reset-verification.json';
import recoveryEmailVerification from '../../../../api/src/user/auth/mail/__fixtures__/recovery-email-verification.json';
import findEmailVerification from '../../../../api/src/user/auth/mail/__fixtures__/find-email-verification.json';
import signupVerification from '../../../../api/src/user/auth/mail/__fixtures__/signup-verification.json';

export interface RenderedAuthMail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}

/** Each rendered mail by its fixture file name (without .json). */
export const AUTH_MAIL_FIXTURES = {
  'signup-verification': signupVerification,
  'password-reset-verification': passwordResetVerification,
  'password-change-verification': passwordChangeVerification,
  'recovery-email-verification': recoveryEmailVerification,
  'find-email-verification': findEmailVerification,
  'password-changed': passwordChanged,
  'legal-revision-notice': legalRevisionNotice,
} as const satisfies Record<string, RenderedAuthMail>;

export type AuthMailFixtureName = keyof typeof AUTH_MAIL_FIXTURES;
