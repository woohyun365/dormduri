import { notificationKindLines } from '@web/screens/notifications/model/notificationCopy';
import { restrictedCopy, withdrawalCopy } from '@web/screens/safety/model/restrictedCopy';
import { appealCopy, measureReasonLabels } from '@web/screens/safety/model/safetyCopy';
import {
  appealDecisionCopy,
  inquiryDetailCopy,
  inquiryFormCopy,
} from '@web/screens/support/model/supportCopy';
import { inquiryPath, servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page } from '@playwright/test';
import { loginOnScreen } from '../support/auth-accounts';
import { queryRunSchema } from '../support/ops-database';
import { createOpsMember } from '../support/ops-members';
import { loginOperator } from '../support/ops-operators';
import { expect, test } from '../support/ops-recording';
import { decideAppeal, memberId, openMeasures, stopAccount } from '../support/ops-sanctions';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';

const backoffice = { baseURL: BACKOFFICE_WEB_URL };
const service = { baseURL: USER_WEB_URL };

const expectRestricted = async (page: Page, title: string) => {
  await expect(page).toHaveURL(new RegExp(`${servicePaths.restricted}$`, 'u'));
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
};

/** What the restriction's page says of the measure's last day. */
const endOf = (page: Page) =>
  page
    .getByRole('main')
    .locator('dl > div')
    .filter({ has: page.getByText(restrictedCopy.end, { exact: true }) })
    .locator('dd');

/** Writes the inquiry or appeal the form is open for. */
async function writeInquiry(
  page: Page,
  { subject, body }: { subject: string; body: string },
  submit: string,
) {
  await page.getByLabel(inquiryFormCopy.subject, { exact: true }).fill(subject);
  await page.getByLabel(inquiryFormCopy.body, { exact: true }).fill(body);
  await page.getByRole('button', { name: submit, exact: true }).click();
}

const openedInquiry = (page: Page) => new URL(page.url()).pathname.split('/').at(-1)!;

/** A suspended member logs in, finds the service's pages lead to the restriction, and is let back in by the appeal. */
test('a suspended member appeals and gets back in without a new login', async ({
  openRecordedContext,
}) => {
  test.setTimeout(120_000);
  const member = createOpsMember('suspended');
  const operator = await loginOperator(
    await openRecordedContext('operator', backoffice),
    'operator-support',
  );
  await openMeasures(operator, memberId(member));
  await stopAccount(operator, { severity: '중대', measure: '이용 정지' });

  const page = await (await openRecordedContext('member', service)).newPage();
  await loginOnScreen(page, member);
  await expectRestricted(page, restrictedCopy.titles.SUSPENSION);
  const main = page.getByRole('main');
  await expect(main).toContainText(restrictedCopy.badge.suspended);
  await expect(main).toContainText(measureReasonLabels.SPAM_OR_AD);
  await expect(endOf(page)).toHaveText(/^\d{4}년 \d{1,2}월 \d{1,2}일 /u);
  for (const path of ['/main', servicePaths.notifications, servicePaths.settings]) {
    await page.goto(path);
    await expectRestricted(page, restrictedCopy.titles.SUSPENSION);
  }
  expect(await page.evaluate(async () => (await fetch('/api/notifications')).status)).toBe(403);

  const write = main.getByRole('link', { name: appealCopy.write });
  const appealForm = (await write.getAttribute('href'))!;
  await write.click();
  await writeInquiry(
    page,
    { subject: '정지를 다시 봐 주세요', body: '광고가 아니라 동아리 소개였어요.' },
    inquiryFormCopy.appealSubmit,
  );
  await expect(
    page.getByRole('status').filter({ hasText: inquiryDetailCopy.sent.appeal }),
  ).toBeVisible();
  // The notice comes up before the page moves on, so the id is read once the inquiry's own address is there.
  await expect(page).toHaveURL(new RegExp(`${servicePaths.inquiries}/(?!new)[^/]+$`, 'u'));
  const appealId = openedInquiry(page);
  await page.getByLabel(inquiryDetailCopy.reply, { exact: true }).fill('소개 글을 함께 봐 주세요.');
  await page.getByRole('button', { name: inquiryDetailCopy.replySend, exact: true }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: '소개 글을 함께 봐 주세요.' }),
  ).toBeVisible();
  await page.goto(servicePaths.restricted);
  await expect(main).toContainText(restrictedCopy.appeal.reviewingBadge);

  // The address of the form still opens. The service refuses a second appeal of the measure and the first one opens.
  await page.goto(appealForm);
  const second = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/support/tickets' &&
      response.request().method() === 'POST',
  );
  await writeInquiry(
    page,
    { subject: '다시 이의를 신청해요', body: '한 번 더 봐 주세요.' },
    inquiryFormCopy.appealSubmit,
  );
  expect((await second).status()).toBe(409);
  await expect(page).toHaveURL(new RegExp(`${inquiryPath(appealId)}$`, 'u'));
  await page.goto(servicePaths.inquiries);
  await expect(main.getByRole('link', { name: /정지를 다시 봐 주세요/u })).toHaveCount(1);
  await expect(main).not.toContainText('다시 이의를 신청해요');

  await decideAppeal(operator, appealId, 'REVOKED', '다시 확인하고 정지를 취소했어요.');

  await page.goto('/main');
  await expect(page.getByRole('navigation', { name: '메인 네비게이션' })).toBeVisible();
  await expect(page).toHaveURL(/\/main/u);
  await page.goto(servicePaths.notifications);
  await expect(
    main.getByRole('link', {
      name: new RegExp(notificationKindLines.SUPPORT_APPEAL_RESOLVED, 'u'),
    }),
  ).toHaveCount(1);
});

/** Asks for the withdrawal from the restriction's page and returns the id of the inquiry it makes. */
async function askForWithdrawal(page: Page): Promise<string> {
  await page.getByRole('link', { name: restrictedCopy.ways.withdraw, exact: true }).click();
  await page.getByRole('checkbox', { name: withdrawalCopy.agree }).check();
  await page.getByRole('button', { name: withdrawalCopy.submit, exact: true }).click();
  await expect(page.getByRole('main')).toContainText(withdrawalCopy.inquiry.body);
  await expect(page).toHaveURL(new RegExp(`${servicePaths.inquiries}/[^/]+$`, 'u'));
  return openedInquiry(page);
}

/** The operators act on the request the member sent, and on no request of another member. */
test('a suspended member asks for the withdrawal and an operator runs it', async ({
  openRecordedContext,
}) => {
  test.setTimeout(120_000);
  const operator = await loginOperator(
    await openRecordedContext('operator', backoffice),
    'operator-support',
  );
  const askedBy = async (label: string) => {
    const member = createOpsMember(label);
    const id = memberId(member);
    await openMeasures(operator, id);
    await stopAccount(operator, { severity: '중대', measure: '이용 정지' });
    const page = await (await openRecordedContext(label, service)).newPage();
    await loginOnScreen(page, member);
    await expectRestricted(page, restrictedCopy.titles.SUSPENSION);
    return { member, id, request: await askForWithdrawal(page) };
  };
  const other = await askedBy('other-member');
  const { member, id, request } = await askedBy('member');
  const waiting = () =>
    queryRunSchema(
      `SELECT id FROM "SafetyRetentionRequest"
        WHERE kind = 'ACCOUNT_DELETION' AND "targetUserId" = $1 AND "skippedAt" IS NULL`,
      [id],
    ).length;

  await openMeasures(operator, id);
  await operator.getByRole('button', { name: '탈퇴 실행하기' }).click();
  const dialog = operator.getByRole('alertdialog', { name: '회원 탈퇴 실행' });
  await dialog.getByLabel('요청을 받은 곳').selectOption({ label: '로그인해서 보낸 문의' });
  await dialog.getByLabel('이유(필수)').fill('여정 확인');
  await dialog.getByLabel('문의 id').fill(other.request);
  await dialog.getByRole('button', { name: '탈퇴 실행', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('실행하지 않았습니다.');
  expect(waiting()).toBe(0);
  await dialog.getByLabel('문의 id').fill(request);
  await dialog.getByRole('button', { name: '탈퇴 실행', exact: true }).click();
  await expect(
    operator.getByRole('status').filter({ hasText: '탈퇴를 요청했습니다.' }),
  ).toBeVisible();
  expect(waiting()).toBe(1);
  // The request waits for the member service: the account is still there.
  expect(memberId(member)).toBe(id);
});

/** An appeal that came by mail is written down by the operators, and its result still reaches the member. */
test('a banned member reads the result of an appeal sent by mail', async ({
  openRecordedContext,
}) => {
  test.setTimeout(120_000);
  const member = createOpsMember('banned');
  const operator = await loginOperator(
    await openRecordedContext('operator', backoffice),
    'operator-support',
  );
  await openMeasures(operator, memberId(member));
  await stopAccount(operator, { severity: '심각', measure: '영구 정지' });

  const page = await (await openRecordedContext('member', service)).newPage();
  await loginOnScreen(page, member);
  await expectRestricted(page, restrictedCopy.titles.PERMANENT_BAN);
  const main = page.getByRole('main');
  // The measure is read after the title, and only then does its end say that there is none.
  await expect(main).toContainText(measureReasonLabels.SPAM_OR_AD);
  await expect(main.getByText(restrictedCopy.badge.banned, { exact: true })).toBeVisible();
  await expect(endOf(page)).toHaveText(restrictedCopy.noEnd.PERMANENT_BAN);

  await operator.getByRole('button', { name: /^메일 이의 적기: 영구 정지/u }).click();
  const mailed = operator.getByRole('dialog', { name: '메일 이의 적기' });
  await mailed.getByLabel('메일을 보낸 주소').fill(member.email);
  await mailed.getByLabel('제목').fill('영구 정지를 다시 봐 주세요');
  await mailed.getByLabel('내용').fill('광고가 아니라 동아리 소개였어요.');
  await mailed.getByRole('button', { name: '이의 접수하기', exact: true }).click();
  await expect(
    operator.getByRole('status').filter({ hasText: '이의를 접수했습니다.' }),
  ).toBeVisible();

  await page.goto(servicePaths.restricted);
  await expect(main).toContainText(restrictedCopy.appeal.reviewingBadge);
  const written = main.getByRole('link', { name: new RegExp(appealCopy.written, 'u') });
  const appealId = (await written.getAttribute('href'))!.split('/').at(-1)!;
  const answer = '다시 확인했지만 조치를 그대로 두기로 했어요.';
  await decideAppeal(operator, appealId, 'UPHELD', answer);

  await page.goto(servicePaths.restricted);
  await expect(main).toContainText(restrictedCopy.appeal.reviewedBadge);
  await written.click();
  await expect(page).toHaveURL(new RegExp(`${inquiryPath(appealId)}$`, 'u'));
  await expect(main).toContainText(appealDecisionCopy.title.UPHELD);
  await expect(page.getByRole('listitem').filter({ hasText: answer })).toContainText(
    inquiryDetailCopy.sender.OPERATOR,
  );
});
