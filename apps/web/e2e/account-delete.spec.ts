import { expect, test, type Page, type Route } from '@playwright/test';
import { deleteCopy } from '@/screens/account/model/deleteCopy';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// The question before leaving the service (#1565) holds a history entry of its own, so what a real browser and Next.js
// do with that entry is checked here: going back closes only the question, and a refusal that sends the member to
// another page gets there.
const question = (page: Page) => page.getByRole('alertdialog', { name: deleteCopy.confirm.title });
const agreeBox = (page: Page) => page.getByRole('checkbox', { name: deleteCopy.agree });
const passwordField = (page: Page) => page.getByLabel(deleteCopy.passwordLabel, { exact: true });

/** Answers the request to leave alone: the read of the same address stays with the route under it. */
const answerLeaving = (page: Page, answer: (route: Route) => Promise<void>) =>
  page.route('**/api/auth/delete-account', (route) =>
    route.request().method() === 'POST' ? answer(route) : route.fallback(),
  );

const holdsQuestionEntry = (page: Page) =>
  page.evaluate(() => 'dormduriWindow' in (history.state ?? {}));

async function askToLeave(page: Page) {
  await agreeBox(page).check();
  await passwordField(page).fill('sample-password');
  await page.getByRole('button', { name: deleteCopy.submit }).click();
  await expect(question(page)).toBeVisible();
}

test.describe('탈퇴 확인 창', () => {
  let requests: number;

  test.beforeEach(async ({ page, context, baseURL }) => {
    requests = 0;
    page.on('request', (request) => {
      if (request.method() !== 'POST') return;
      if (request.url().endsWith('/api/auth/delete-account')) requests += 1;
    });
    await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
    await page.route('**/api/auth/session/resolve', (route) =>
      route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
    );
    await page.goto(servicePaths.settings);
    await page.goto(accountPaths.delete);
  });

  test('뒤로 가기는 창만 닫고, 한 번 더 가면 앞 화면으로 간다', async ({ page }) => {
    await askToLeave(page);
    await expect(
      question(page).getByRole('button', { name: deleteCopy.confirm.cancel }),
    ).toBeFocused();

    await page.goBack();

    await expect(question(page)).toBeHidden();
    await expect(page).toHaveURL(accountPaths.delete);
    await expect(passwordField(page)).toHaveValue('sample-password');
    await expect(page.getByRole('button', { name: deleteCopy.submit })).toBeFocused();
    expect(requests).toBe(0);

    await page.goBack();
    await expect(page).toHaveURL(servicePaths.settings);
  });

  test('비밀번호 칸에서 Enter로 연 창을 Esc로 닫으면 초점이 단추로 간다', async ({ page }) => {
    await agreeBox(page).check();
    await passwordField(page).fill('sample-password');
    await passwordField(page).press('Enter');
    await expect(question(page)).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(question(page)).toBeHidden();
    await expect(page.getByRole('button', { name: deleteCopy.submit })).toBeFocused();
    expect(requests).toBe(0);
  });

  test('비밀번호가 틀리면 창이 닫히고 칸에서 알린다', async ({ page }) => {
    await answerLeaving(page, (route) =>
      route.fulfill({ status: 400, json: { code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' } }),
    );
    await askToLeave(page);
    await question(page).getByRole('button', { name: deleteCopy.confirm.submit }).click();

    await expect(question(page)).toBeHidden();
    await expect(page.getByText(deleteCopy.wrongPassword)).toBeVisible();
    await expect(passwordField(page)).toBeFocused();
    expect(requests).toBe(1);
  });

  test('고른 이유는 다시 누르면 해제되고, 비밀번호가 틀려도 남아 다음 요청에 담긴다', async ({
    page,
  }) => {
    const bodies: unknown[] = [];
    await answerLeaving(page, (route) => {
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ status: 400, json: { code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' } });
    });
    const { HARD_TO_USE, OTHER } = deleteCopy.reason.options;
    const reason = (name: string) => question(page).getByRole('radio', { name });
    const leave = () =>
      question(page).getByRole('button', { name: deleteCopy.confirm.submit }).click();

    await askToLeave(page);
    await reason(OTHER).click();
    await expect(reason(OTHER)).toBeChecked();
    await reason(OTHER).click();
    await expect(reason(OTHER)).not.toBeChecked();
    await leave();
    await expect(question(page)).toBeHidden();

    // With the keyboard: Space chooses and takes back, the arrow keys move the choice.
    await askToLeave(page);
    await reason(HARD_TO_USE).focus();
    await page.keyboard.press('Space');
    await expect(reason(HARD_TO_USE)).toBeChecked();
    await page.keyboard.press('Space');
    await expect(reason(HARD_TO_USE)).not.toBeChecked();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await expect(reason(HARD_TO_USE)).toBeChecked();
    await leave();
    await expect(question(page)).toBeHidden();

    await askToLeave(page);
    await expect(reason(HARD_TO_USE)).toBeChecked();
    expect(bodies).toEqual([
      { password: 'sample-password' },
      { password: 'sample-password', reason: 'HARD_TO_USE' },
    ]);
    // The answer stays in the page alone.
    const kept = await page.evaluate(() =>
      [location.href, JSON.stringify(history.state), JSON.stringify({ ...localStorage })]
        .concat(JSON.stringify({ ...sessionStorage }), document.cookie)
        .join(' '),
    );
    expect(kept).not.toContain('HARD_TO_USE');
  });

  test('그 밖의 이유에 쓴 글은 그 이유로 탈퇴할 때만 담긴다', async ({ page }) => {
    const bodies: unknown[] = [];
    await page.route('**/api/auth/delete-account', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { takesNote: true } });
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ status: 400, json: { code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' } });
    });
    await page.goto(accountPaths.delete);
    const { HARD_TO_USE, OTHER } = deleteCopy.reason.options;
    const reason = (name: string) => question(page).getByRole('radio', { name });
    const field = question(page).getByRole('textbox', { name: deleteCopy.note.label });
    const leave = async () => {
      await question(page).getByRole('button', { name: deleteCopy.confirm.submit }).click();
      await expect(question(page)).toBeHidden();
    };

    await askToLeave(page);
    await expect(field).toBeHidden();
    await reason(OTHER).click();
    await expect(field).toBeInViewport({ ratio: 1 });
    await field.fill('직접 쓴 글');
    await reason(HARD_TO_USE).click();
    await expect(field).toBeHidden();
    await leave();

    await askToLeave(page);
    await reason(OTHER).click();
    await expect(field).toHaveValue('직접 쓴 글');
    await leave();

    expect(bodies).toEqual([
      { password: 'sample-password', reason: 'HARD_TO_USE' },
      { password: 'sample-password', reason: 'OTHER', note: '직접 쓴 글' },
    ]);
  });

  test('탈퇴가 끝나면 완료 화면이 남는다', async ({ page }) => {
    await answerLeaving(page, (route) =>
      route.fulfill({
        json: { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-26T00:00:00.000Z' },
      }),
    );
    await askToLeave(page);
    await expect.poll(() => holdsQuestionEntry(page)).toBe(true);
    await question(page).getByRole('button', { name: deleteCopy.confirm.submit }).click();

    await expect(
      page.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeFocused();
    // The question's history entry is given back meanwhile; the screen is still there after it.
    await expect.poll(() => holdsQuestionEntry(page)).toBe(false);
    await expect(
      page.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeVisible();
  });

  test('그사이 로그인이 끝났으면 로그인 화면으로 간다', async ({ page, context }) => {
    await askToLeave(page);
    await page.route('**/api/auth/session/resolve', (route) =>
      route.fulfill({ json: { status: 'unauthenticated' } }),
    );
    await answerLeaving(page, async (route) => {
      await context.clearCookies();
      await route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    });
    await question(page).getByRole('button', { name: deleteCopy.confirm.submit }).click();

    await expect(page).toHaveURL(/\/login\?next=/u);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(question(page)).toBeHidden();
  });

  test('창이 떠 있는 동안 로그인이 끝난 것을 알아도 로그인 화면으로 간다', async ({
    page,
    context,
  }) => {
    let answer = () => {};
    const asked = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/api/auth/session/resolve', async (route) => {
      await asked;
      await context.clearCookies();
      await route.fulfill({ json: { status: 'unauthenticated' } });
    });
    await page.goto(accountPaths.delete);
    await askToLeave(page);
    answer();

    await expect(page).toHaveURL(/\/login\?next=/u);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(question(page)).toBeHidden();
    expect(requests).toBe(0);
  });
});
