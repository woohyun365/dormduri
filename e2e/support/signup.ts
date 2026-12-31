import { expect, type Page } from '@playwright/test';
import { codeStepCopy } from '@web/screens/auth/model/codeStepCopy';
import { questionName } from '@web/screens/auth/model/question';
import {
  signupAcademicCopy,
  signupCompleteCopy,
  signupConsentCopy,
  signupCredentialsCopy,
  signupFlowCopy,
} from '@web/screens/auth/model/signupCopy';
import { emailCodeCopy } from '@web/screens/ui/model/emailCodeCopy';
import { markStubMail, stubMailCode, waitForCodeCheckRoom } from './stub-mail';

const PASSWORD = 'Journey-e2e-2026';

function question(page: Page, title: Parameters<typeof questionName>[0]) {
  return page.getByRole('heading', { level: 1, name: questionName(title), exact: true });
}

/**
 * Signs a new member up on the open `/signup` page, to the screen that says it is done. For journeys that need a signup
 * and look at something else; the signup itself is `auth-signup.spec.ts`'s to check.
 */
export async function signUp(page: Page, { email, nickname }: { email: string; nickname: string }) {
  const next = page.getByRole('button', { name: signupFlowCopy.next, exact: true });
  const fill = (name: string, value: string) =>
    page.getByRole('textbox', { name, exact: true }).fill(value);

  await fill(emailCodeCopy.emailLabel, email);
  const mark = markStubMail();
  await page.getByRole('button', { name: emailCodeCopy.request }).click();
  await expect(question(page, codeStepCopy.title)).toBeVisible();
  const code = await stubMailCode('signup', mark);
  await waitForCodeCheckRoom('signup');
  await fill(emailCodeCopy.codeLabel, code);

  await expect(question(page, signupConsentCopy.title)).toBeVisible();
  await page.getByRole('checkbox', { name: signupConsentCopy.all }).check();
  await next.click();

  await fill(signupCredentialsCopy.nicknameLabel, nickname);
  await next.click();
  await expect(question(page, signupCredentialsCopy.passwordTitle)).toBeVisible();
  await fill(signupCredentialsCopy.password.label, PASSWORD);
  await fill(signupCredentialsCopy.password.confirmLabel, PASSWORD);
  await next.click();

  await page.getByRole('radio', { name: '춘천캠퍼스' }).click();
  await expect(question(page, signupAcademicCopy.genderTitle)).toBeVisible();
  await page.getByRole('radio').first().click();
  for (const [label, nth] of [
    [signupAcademicCopy.collegeLabel, 0],
    [signupAcademicCopy.birthYearLabel, 2],
  ] as const) {
    await page.getByRole('combobox', { name: label }).click();
    await page.getByRole('option').nth(nth).click();
  }
  await page.getByRole('button', { name: signupAcademicCopy.submit, exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: signupCompleteCopy.title }),
  ).toBeVisible();
}
