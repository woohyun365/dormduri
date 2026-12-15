import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { LEGAL_NOTICE_DAYS } from '@repo/shared/backoffice';
import { totpCode } from '@backoffice-web/e2e/support/totp';
import { addVirtualAuthenticator } from '@backoffice-web/e2e/support/virtual-authenticator';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { reconsentCopy } from '@web/screens/auth/model/reconsentCopy';
import { legalDocumentNames, legalScreenCopy } from '@web/screens/legal/model/legalScreenCopy';
import { createAuthE2eAccount, loginOnScreen } from './support/auth-accounts';
import { addKstDays, bringReconsentVersionIntoEffect, kstDate } from './support/legal-reconsent';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from './support/ports';

/**
 * A privacy policy version published in the backoffice reaches the user Web through the user API (Owner S2-Q4): the
 * only owner drafts a revision from the version in effect, asks for its publication and approves it as the only
 * approver with a reason and a passkey re-authentication; the user Web's `/privacy` then lists the new version as
 * scheduled, and its version address shows the new paragraph. Both APIs read the run's one schema (global-setup.ts).
 *
 * A terms of service version that asks for consent (VL-23 of the Auth scenario catalog) then reaches members at login:
 * once it is in effect, a member who signs in goes to the reconsent screen and comes back to the service after agreeing.
 * The run has one owner bootstrap code (global-setup.ts), so the owner registers once before both journeys, which run
 * in order without retries (a retry would register again with a code already used).
 */
const OWNER_PASSWORD = 'owner cross-app e2e password 2026';
const PRIVACY = legalDocumentNames.PRIVACY_POLICY;
const TERMS = legalDocumentNames.TERMS_OF_SERVICE;
const ADDED_PARAGRAPH = '이 문단은 교차 app e2e가 백오피스에서 더한 새 판의 문단입니다.';
const TERMS_PARAGRAPH = '이 문단은 교차 app e2e가 재동의를 묻는 이용약관 판에 더한 문단입니다.';
const labels = legalScreenCopy.versionStatusLabel;

/** The menu link of a legal screen (the page body may hold a `게시 요청 보기` link too). */
async function openLegal(page: Page, name: '문서 판' | '게시 요청') {
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name, exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test.describe.serial('Legal publication from the backoffice to the user Web', () => {
  test.describe.configure({ retries: 0 });

  let backoffice: BrowserContext;
  let page: Page;
  const reauthenticated: number[] = [];

  test.beforeAll(async ({ browser }) => {
    backoffice = await browser.newContext({ baseURL: BACKOFFICE_WEB_URL });
    page = await backoffice.newPage();
    await addVirtualAuthenticator(backoffice, page, 'internal');
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/auth/reauthentication') {
        reauthenticated.push(response.status());
      }
    });

    // The first owner registers with the bootstrap code the global setup issued.
    const code = process.env.BACKOFFICE_E2E_BOOTSTRAP_CODE;
    expect(code, 'the global setup issues the bootstrap code').toBeTruthy();
    await page.goto('/register');
    await page.getByLabel('등록 code', { exact: true }).fill(code!);
    await page.getByRole('button', { name: '다음' }).click();
    await page.getByLabel('비밀번호', { exact: true }).fill(OWNER_PASSWORD);
    await page.getByLabel('비밀번호 확인', { exact: true }).fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'passkey 만들고 등록' }).click();
    await expect(page.getByRole('list', { name: '복구 code' }).getByRole('listitem')).toHaveCount(
      10,
    );
    const secret = (await page.getByTestId('totp-secret').textContent())!.trim();
    await page.getByLabel('인증 앱의 6자리 code', { exact: true }).fill(totpCode(secret));
    await page.getByRole('button', { name: 'TOTP 확인' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'TOTP를 확인했습니다.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '시작하기' }).click();
  });

  test.afterAll(async () => {
    await backoffice?.close();
  });

  test('a privacy version the backoffice publishes is scheduled on the user Web', async ({
    browser,
  }) => {
    // A general revision from the privacy policy in effect, with one paragraph more.
    await openLegal(page, '문서 판');
    await page
      .getByRole('region', { name: `${PRIVACY} 판 목록` })
      .getByRole('row')
      .filter({ hasText: '시행 중' })
      .getByRole('link')
      .click();
    await page.getByRole('button', { name: '이 판으로 새 초안 만들기' }).click();
    const drawer = page.getByRole('dialog', { name: '이 판으로 새 초안' });
    await drawer.getByLabel('변경 요약', { exact: true }).fill('교차 app e2e 문단을 더합니다.');
    await drawer.getByRole('button', { name: '초안 만들기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '초안 편집' })).toBeVisible();
    await page.getByRole('button', { name: '문단 더하기' }).click();
    await page
      .getByRole('group', { name: /· 문단$/u })
      .last()
      .getByLabel('문단', { exact: true })
      .fill(ADDED_PARAGRAPH);
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: '초안을 저장했습니다.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '게시 승인 요청' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: '게시 승인을 요청했습니다.' }),
    ).toBeVisible();

    // The only approver approves its own request with a reason; the API asks for a passkey first.
    await openLegal(page, '게시 요청');
    const request = page.getByRole('region', { name: `게시 요청 · ${PRIVACY}` });
    await expect(request.getByText('대기', { exact: true })).toBeVisible();
    const decision = request.getByRole('form', { name: /결정$/u });
    await decision
      .getByRole('checkbox', { name: '대조표와 고지 등급·시행일을 확인했습니다' })
      .check();
    await decision
      .getByLabel('자기 승인 사유(필수)', { exact: true })
      .fill('승인 권한 운영자가 한 명뿐임');
    await decision.getByRole('button', { name: '승인' }).click();
    await expect(decision).toHaveCount(0);
    await expect(request.getByText('자기 승인', { exact: true })).toBeVisible();
    expect(reauthenticated).toEqual([200]);

    // The user Web reads the user API, which reads the version the backoffice API wrote.
    const user = await browser.newContext({ baseURL: USER_WEB_URL });
    const reader = await user.newPage();
    await reader.goto('/privacy');
    const versions = reader.getByRole('region', { name: legalScreenCopy.versionsTitle });
    const scheduled = versions.getByRole('link', {
      name: new RegExp(`^${labels.scheduled} .+부터 ${legalScreenCopy.viewVersionLabel}$`, 'u'),
    });
    await expect(scheduled).toHaveAttribute('href', /^\/privacy\?version=\d{4}-\d{2}-\d{2}$/u);
    await reader.goto((await scheduled.getAttribute('href'))!);
    await expect(
      reader.getByRole('note').filter({ hasText: labels.scheduled }).first(),
    ).toContainText(legalScreenCopy.viewingScheduledNotice('')[1]!);
    // The body shows the new paragraph, and the comparison with the version in effect shows it on this version's side.
    const comparison = reader.getByRole('region', { name: legalScreenCopy.comparisonTitle });
    await expect(comparison.getByText(ADDED_PARAGRAPH)).toHaveCount(1);
    await expect(reader.getByText(ADDED_PARAGRAPH)).toHaveCount(2);
    await expect(reader.getByText(ADDED_PARAGRAPH).first()).toBeVisible();
    await user.close();
  });

  test('VL-23 a terms of service version that asks for consent sends a member to reconsent at login', async ({
    browser,
  }) => {
    // One member per device context, made before the version is in effect: a member who agrees once has agreed.
    const members = {
      desktop: createAuthE2eAccount('vl23d'),
      mobile: createAuthE2eAccount('vl23m'),
    };

    // A significant revision of the terms in effect that asks for consent, from the earliest date the notice allows.
    await openLegal(page, '문서 판');
    await page
      .getByRole('region', { name: `${TERMS} 판 목록` })
      .getByRole('row')
      .filter({ hasText: '시행 중' })
      .getByRole('link')
      .click();
    await page.getByRole('button', { name: '이 판으로 새 초안 만들기' }).click();
    const drawer = page.getByRole('dialog', { name: '이 판으로 새 초안' });
    await drawer
      .getByLabel('변경 요약', { exact: true })
      .fill('교차 app e2e 재동의 문단을 더합니다.');
    await drawer.getByRole('button', { name: '초안 만들기' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '초안 편집' })).toBeVisible();
    await page.getByLabel('고지 등급', { exact: true }).selectOption({ label: '중대' });
    await page
      .getByLabel('제안 시행일', { exact: true })
      .fill(addKstDays(kstDate(), LEGAL_NOTICE_DAYS.SIGNIFICANT));
    await page.getByRole('checkbox', { name: /^재동의 필요/u }).check();
    await page.getByRole('button', { name: '문단 더하기' }).click();
    await page
      .getByRole('group', { name: /· 문단$/u })
      .last()
      .getByLabel('문단', { exact: true })
      .fill(TERMS_PARAGRAPH);
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: '초안을 저장했습니다.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '게시 승인 요청' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: '게시 승인을 요청했습니다.' }),
    ).toBeVisible();

    await openLegal(page, '게시 요청');
    const request = page.getByRole('region', { name: `게시 요청 · ${TERMS}` });
    await expect(request.getByText('대기', { exact: true })).toBeVisible();
    const decision = request.getByRole('form', { name: /결정$/u });
    await decision
      .getByRole('checkbox', { name: '대조표와 고지 등급·시행일을 확인했습니다' })
      .check();
    await decision
      .getByLabel('자기 승인 사유(필수)', { exact: true })
      .fill('승인 권한 운영자가 한 명뿐임');
    await decision.getByRole('button', { name: '승인' }).click();
    await expect(decision).toHaveCount(0);
    await expect(request.getByText('자기 승인', { exact: true })).toBeVisible();

    // The notice days pass: the version is in effect from today.
    bringReconsentVersionIntoEffect();

    for (const [device, member] of [
      ['Desktop Chrome', members.desktop],
      ['Pixel 5', members.mobile],
    ] as const) {
      const context = await browser.newContext({
        ...devices[device],
        baseURL: USER_WEB_URL,
        storageState: { cookies: [], origins: [] },
      });
      const reader = await context.newPage();
      await loginOnScreen(reader, member);
      await expect(reader).toHaveURL(/\/reconsent(?:\?|$)/u);
      await expect(
        reader.getByRole('heading', { level: 1, name: reconsentCopy.title }),
      ).toBeVisible();
      const agreements = reader.getByRole('checkbox', { name: /에 동의합니다$/u });
      await expect(agreements).toHaveCount(1);
      await agreements.check();
      await reader.getByRole('button', { name: reconsentCopy.submit, exact: true }).click();
      await expect(reader).toHaveURL(/\/account$/u);
      await expect(
        reader.getByRole('heading', { level: 1, name: arrivalCopy.title }),
      ).toBeVisible();
      await context.close();
    }
  });
});
