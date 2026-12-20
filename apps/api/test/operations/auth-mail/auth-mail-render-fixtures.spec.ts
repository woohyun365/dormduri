import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { legalDocumentKindSchema } from '@repo/legal-contract';
import { describe, expect, it } from 'vitest';
import type { AuthMailInput } from '../../../src/auth/mail/auth-mail-content.js';
import { legalRevisionNoticeMailInput } from '../../../src/auth/mail/auth-mail-legal-notice.js';
import { renderAuthMail } from '../../../src/auth/mail/auth-mail-render.js';

// The rendered mails kept for the Web mail preview stories: each confirmed mail as renderAuthMail
// sends it (subject, HTML and text part), one JSON file per mail in src/auth/mail/__fixtures__ beside
// the renderer, so the Web needs no renderer of its own. A render change fails here until the same PR
// rewrites the fixtures. Rewrite them from apps/api with:
//   pnpm exec vitest run --config ./vitest.config.unit.ts test/operations/auth-mail/auth-mail-render-fixtures.spec.ts -u
// Vitest writes the files when this spec ends, so after adding a mail run it once more for the fixture
// list check. Vitest does not delete the file of a mail this spec stops rendering: delete it by hand.
// The fixtures are data: nest build compiles .ts files only, so they never reach the runtime image.

const FIXTURES = new URL('../../../src/auth/mail/__fixtures__/', import.meta.url);
const SECOND_REVISION_DRAFT = new URL(
  '../../../prisma/seed-data/reference/legal/privacy-policy-second-revision.draft.json',
  import.meta.url,
);

// A made-up code and the ten minute expiry the verification mails carry.
const CODE = '482913';

// The revision notice of the seed's next privacy policy draft, so the preview shows a real summary.
function seedRevisionNoticeInput(): AuthMailInput {
  const draft = JSON.parse(readFileSync(SECOND_REVISION_DRAFT, 'utf8')) as {
    kind: string;
    proposedEffectiveDate: string;
    changeSummary: string;
  };
  return legalRevisionNoticeMailInput({
    documentKind: legalDocumentKindSchema.parse(draft.kind),
    appliesFrom: draft.proposedEffectiveDate,
    changeSummary: draft.changeSummary,
  });
}

const mails: ReadonlyArray<readonly [string, AuthMailInput]> = [
  ['signup-verification', { kind: 'SIGNUP_VERIFICATION', code: CODE, expiresInSeconds: 600 }],
  [
    'password-reset-verification',
    { kind: 'PASSWORD_RESET_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  ],
  [
    'password-change-verification',
    { kind: 'PASSWORD_CHANGE_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  ],
  [
    'recovery-email-verification',
    { kind: 'RECOVERY_EMAIL_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  ],
  [
    'find-email-verification',
    { kind: 'FIND_EMAIL_VERIFICATION', code: CODE, expiresInSeconds: 600 },
  ],
  ['password-changed', { kind: 'PASSWORD_CHANGED' }],
  ['legal-revision-notice', seedRevisionNoticeInput()],
];

describe('auth mail render fixtures', () => {
  it.each(mails)('%s fixture equals the rendered mail', async (name, input) => {
    const mail = renderAuthMail(input);

    await expect(`${JSON.stringify(mail, null, 2)}\n`).toMatchFileSnapshot(
      fileURLToPath(new URL(`${name}.json`, FIXTURES)),
    );
  });

  it('keeps exactly one fixture per rendered mail', () => {
    expect(readdirSync(FIXTURES).sort()).toEqual(mails.map(([name]) => `${name}.json`).sort());
  });
});
