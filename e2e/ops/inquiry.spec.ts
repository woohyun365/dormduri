import {
  notificationCopy,
  notificationKindLines,
} from '@web/screens/notifications/model/notificationCopy';
import {
  inquiriesCopy,
  inquiryDetailCopy,
  inquiryFormCopy,
  supportCategoryLabels,
} from '@web/screens/support/model/supportCopy';
import { activityCopy } from '@web/screens/ui/model/activityCopy';
import { inquiryPath, servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page } from '@playwright/test';
import { loginOnScreen } from '../support/auth-accounts';
import { createOpsMember } from '../support/ops-members';
import { loginOperator } from '../support/ops-operators';
import { openConnectedScreen } from '../support/ops-realtime';
import { expect, test } from '../support/ops-recording';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';

const INQUIRY = { subject: '프로필 사진이 올라가지 않아요', body: '사진을 고르면 화면이 멈춰요.' };
const ANSWER = '사진 크기를 줄여 다시 올려 주세요.';
const SECOND_ANSWER = '사진 크기 제한을 늘렸어요.\n이제 그대로 올릴 수 있어요.';
const THIRD_ANSWER = '잘 올라갔는지 알려 주세요.';
const DRAFT = '쓰던 글';

const row = (page: Page, line: string) =>
  page.getByRole('main').getByRole('link', { name: new RegExp(line, 'u') });
/** The bell: a link on the inbox, a button that opens a window on the other pages of a wide window. */
const bell = (page: Page, name: string) => {
  const bar = page.getByRole('banner');
  return bar
    .getByRole('link', { name, exact: true })
    .or(bar.getByRole('button', { name, exact: true }));
};
const unread = (page: Page, count: number) =>
  bell(page, `${activityCopy.notifications}, ${activityCopy.unread(count)}`);
const noneUnread = (page: Page) => bell(page, activityCopy.notifications);

/** Answers the inquiry the operator has open. */
async function answer(operator: Page, body: string, next: string, done: string) {
  await operator.getByLabel('회원에게 보낼 답변', { exact: true }).fill(body);
  await operator.getByLabel('보낸 뒤 상태', { exact: true }).selectOption({ label: next });
  await operator.getByRole('button', { name: '답변 보내기', exact: true }).click();
  await expect(operator.getByText(done, { exact: true })).toBeVisible();
}

/**
 * A member writes an inquiry, an operator answers it, and the member's open inbox hears of it over the connection the
 * inbox opened. The second answer comes while the member is offline, and the inbox shows it once the network is back. All of
 * it stays one row, the inquiry's (notification-inbox.md NI-R18). The third joins the inquiry the member has open and is writing in.
 */
test('an answered inquiry reaches the member in the open inbox, and after a lost connection', async ({
  openRecordedContext,
}) => {
  test.setTimeout(120_000);
  const member = createOpsMember('inquiry');
  const memberContext = await openRecordedContext('member', { baseURL: USER_WEB_URL });
  const page = await memberContext.newPage();
  await loginOnScreen(page, member);

  await page.goto(servicePaths.newInquiry);
  const kinds = page.getByRole('radiogroup', { name: inquiryFormCopy.category });
  await kinds.getByText(supportCategoryLabels.BUG, { exact: true }).click();
  await expect(kinds.getByRole('radio', { name: supportCategoryLabels.BUG })).toBeChecked();
  await page.getByLabel(inquiryFormCopy.subject, { exact: true }).fill(INQUIRY.subject);
  await page.getByLabel(inquiryFormCopy.body, { exact: true }).fill(INQUIRY.body);
  // The inquiry's page opens after the send, and with it the receipt is read (notification-inbox.md NI-R19).
  const seen = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/notifications/read-target',
  );
  await page.getByRole('button', { name: inquiryFormCopy.submit, exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: inquiryDetailCopy.sent.inquiry }),
  ).toBeVisible();
  expect((await seen).ok()).toBe(true);
  const inquiryId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.goto(servicePaths.inquiries);
  await expect(page.getByRole('heading', { level: 1, name: inquiriesCopy.title })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: INQUIRY.subject })).toBeVisible();

  const connection = await openConnectedScreen(page, servicePaths.notifications);
  const received = row(page, notificationKindLines.SUPPORT_TICKET_CREATED);
  await expect(received).toBeVisible();
  await expect(received).not.toContainText(notificationCopy.unread);
  await expect(noneUnread(page)).toBeVisible();

  const operatorContext = await openRecordedContext('operator', { baseURL: BACKOFFICE_WEB_URL });
  const operator = await loginOperator(operatorContext, 'operator-support');
  await operator.goto('/support');
  await operator.locator(`a[href="/support/${inquiryId}"]`).click();
  await expect(operator.getByRole('heading', { name: INQUIRY.subject })).toBeVisible();
  await page.evaluate(() => Object.assign(window, { opsSamePage: true }));
  await answer(operator, ANSWER, '회원 답 기다림', '답변을 보냈습니다. 회원의 답을 기다립니다.');

  const replied = row(page, notificationKindLines.SUPPORT_TICKET_REPLIED);
  await expect(replied).toBeVisible();
  await expect(page.getByRole('main').getByRole('link').first()).toHaveText(
    new RegExp(notificationKindLines.SUPPORT_TICKET_REPLIED, 'u'),
  );
  await expect(row(page, notificationKindLines.SUPPORT_TICKET_CREATED)).toHaveCount(0);
  await expect(unread(page, 1)).toBeVisible();
  expect(connection).toEqual({ opened: 1, events: 1 });
  expect(await page.evaluate(() => 'opsSamePage' in window), 'the inbox was not loaded again').toBe(
    true,
  );

  await replied.click();
  await expect(page).toHaveURL(new RegExp(`${inquiryPath(inquiryId)}$`, 'u'));
  const answered = page.getByRole('listitem').filter({ hasText: ANSWER });
  await expect(answered).toContainText(inquiryDetailCopy.sender.OPERATOR);
  await expect(page.getByRole('main')).not.toContainText('operator-support');
  await expect(noneUnread(page)).toBeVisible();

  const reopened = await openConnectedScreen(page, servicePaths.notifications);
  await expect(replied).toBeVisible();
  await memberContext.setOffline(true);
  await answer(operator, SECOND_ANSWER, '해결', '답변을 보내고 해결로 바꿨습니다.');
  await expect(noneUnread(page)).toBeVisible();
  await memberContext.setOffline(false);
  await expect(unread(page, 1)).toBeVisible();
  await expect(replied).toHaveCount(1);
  expect(reopened.events, 'the missed answer was read again, not sent again').toBe(0);
  await expect(page.getByRole('heading', { level: 1, name: notificationCopy.title })).toBeVisible();

  await replied.click();
  await expect(page.getByRole('listitem').filter({ hasText: '이제 그대로' })).toBeVisible();
  const box = page.getByRole('textbox', { name: inquiryDetailCopy.reply });
  await box.fill(DRAFT);
  await answer(
    operator,
    THIRD_ANSWER,
    '회원 답 기다림',
    '답변을 보냈습니다. 회원의 답을 기다립니다.',
  );
  await expect(page.getByRole('listitem').filter({ hasText: THIRD_ANSWER })).toBeVisible();
  await expect(box, 'the inquiry was not loaded again').toHaveValue(DRAFT);
  await expect(box).toBeFocused();
});
