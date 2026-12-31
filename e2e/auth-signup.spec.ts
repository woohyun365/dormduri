import { expect, test, type Page } from '@playwright/test';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { emailCodeCopy } from '@web/screens/ui/model/emailCodeCopy';
import { codeStepCopy } from '@web/screens/auth/model/codeStepCopy';
import { questionName } from '@web/screens/auth/model/question';
import {
  signupAcademicCopy,
  signupCompleteCopy,
  signupConsentCopy,
  signupCredentialsCopy,
  signupFlowCopy,
} from '@web/screens/auth/model/signupCopy';
import { runAuthE2eSql, uniqueAuthE2eEmail, uniqueAuthE2eNickname } from './support/auth-accounts';
import { markStubMail, stubMailCode, waitForCodeCheckRoom } from './support/stub-mail';

/**
 * Signup journeys of the Auth scenario catalog (VS-01, VS-06): the screen asks the user API for a code, the stub sender
 * writes it to the run's log (support/stub-mail.ts), and the journey types it like a member reading the mail.
 */
const NEW_PASSWORD = 'Journey-e2e-2026';

async function requestCode(page: Page, email: string) {
  await page.getByRole('textbox', { name: emailCodeCopy.emailLabel, exact: true }).fill(email);
  const mark = markStubMail();
  await page.getByRole('button', { name: emailCodeCopy.request }).click();
  return stubMailCode('signup', mark);
}

async function verifyCode(page: Page, code: string) {
  await waitForCodeCheckRoom('signup');
  // The last digit sends the code.
  await page.getByRole('textbox', { name: emailCodeCopy.codeLabel, exact: true }).fill(code);
}

function question(page: Page, title: Parameters<typeof questionName>[0]) {
  return page.getByRole('heading', { level: 1, name: questionName(title), exact: true });
}

async function pick(page: Page, label: string, nth: number) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option').nth(nth).click();
}

// Every journey starts signed out: the project default storage state is the seeded viewer, and browser.newContext()
// takes it too.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Auth signup journeys', () => {
  test.describe.configure({ retries: 0 });

  test('VS-01 code, consent, login details and academic facts make the account and its first session', async ({
    page,
  }) => {
    const email = uniqueAuthE2eEmail('vs01');
    const nickname = uniqueAuthE2eNickname();
    await page.goto('/signup');

    // A right code goes straight on to the consent step.
    await verifyCode(page, await requestCode(page, email));
    await expect(question(page, signupConsentCopy.title)).toBeVisible();

    await page.getByRole('checkbox', { name: signupConsentCopy.all }).check();
    await page.getByRole('button', { name: signupFlowCopy.next, exact: true }).click();

    // '다음' asks whether the nickname is free and goes on with that answer.
    await page
      .getByRole('textbox', { name: signupCredentialsCopy.nicknameLabel, exact: true })
      .fill(nickname);
    await page.getByRole('button', { name: signupFlowCopy.next, exact: true }).click();
    await expect(question(page, signupCredentialsCopy.passwordTitle)).toBeVisible();

    await page
      .getByRole('textbox', { name: signupCredentialsCopy.password.label, exact: true })
      .fill(NEW_PASSWORD);
    await page
      .getByRole('textbox', { name: signupCredentialsCopy.password.confirmLabel, exact: true })
      .fill(NEW_PASSWORD);
    await page.getByRole('button', { name: signupFlowCopy.next, exact: true }).click();

    // A pressed campus goes on by itself; a gender picked with the keyboard waits for the button.
    await page.getByRole('radio', { name: '춘천캠퍼스' }).click();
    await expect(question(page, signupAcademicCopy.genderTitle)).toBeVisible();
    await page.getByRole('radio').first().focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('radio').first()).toBeChecked();
    await page.waitForTimeout(500);
    await expect(question(page, signupAcademicCopy.genderTitle)).toBeVisible();
    await page.getByRole('button', { name: signupFlowCopy.next, exact: true }).click();
    await pick(page, signupAcademicCopy.collegeLabel, 0);
    await pick(page, signupAcademicCopy.birthYearLabel, 2);
    await page.getByRole('button', { name: signupAcademicCopy.submit, exact: true }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: signupCompleteCopy.title }),
    ).toBeVisible();
    await page.getByRole('link', { name: signupCompleteCopy.submit, exact: true }).click();
    await expect(page).toHaveURL(/\/account$/u);
    await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();

    // One signup wrote the account, its name, its academic facts, its consents and its session together.
    const rows = JSON.parse(
      runAuthE2eSql(
        `
          import pg from 'pg';
          const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
          await client.connect();
          const count = async (sql) => Number((await client.query(sql, [process.env.EMAIL])).rows[0].n);
          const account = 'SELECT id FROM "UserAccount" WHERE "emailNormalized" = $1';
          const result = {
            account: await count(\`SELECT count(*) AS n FROM "UserAccount" WHERE "emailNormalized" = $1\`),
            name: await count(\`SELECT count(*) AS n FROM "UserDisplayIdentity" WHERE "userId" IN (\${account})\`),
            academic: await count(\`SELECT count(*) AS n FROM "UserAcademicIdentity" WHERE "userId" IN (\${account})\`),
            consents: await count(\`SELECT count(*) AS n FROM "LegalAcceptanceRecord" WHERE source = 'SIGNUP' AND "userId" IN (\${account})\`),
            sessions: await count(\`SELECT count(*) AS n FROM "AuthSession" WHERE "userId" IN (\${account})\`),
          };
          await client.end();
          process.stdout.write(JSON.stringify(result));
        `,
        { EMAIL: email },
      ),
    ) as Record<string, number>;
    expect(rows).toMatchObject({ account: 1, name: 1, academic: 1, sessions: 1 });
    expect(rows.consents).toBeGreaterThan(0);
  });

  test('VS-06 a code asked for again makes the earlier code wrong and only the new one passes', async ({
    page,
  }) => {
    await page.clock.install();
    const email = uniqueAuthE2eEmail('vs06');
    await page.goto('/signup');
    const first = await requestCode(page, email);

    // The screen holds the resend for its wait; the API's own cooldown is real time (5 seconds by default).
    await page.waitForTimeout(5_500);
    await page.clock.fastForward('00:31');
    const mark = markStubMail();
    await page.getByRole('button', { name: codeStepCopy.resend }).click();
    // The answer to the resend clears the code field, so the code is typed once the screen says it asked again.
    await expect(
      page.getByRole('status').filter({ hasText: emailCodeCopy.requestedAgain }),
    ).toBeVisible();
    const second = await stubMailCode('signup', mark);
    expect(second).not.toBe(first);

    await verifyCode(page, first);
    await expect(page.getByText(emailCodeCopy.codeInvalid)).toBeVisible();
    await expect(question(page, codeStepCopy.title)).toBeVisible();

    await verifyCode(page, second);
    await expect(question(page, signupConsentCopy.title)).toBeVisible();
  });
});
