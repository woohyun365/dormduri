import {
  notificationCopy,
  notificationKindLines,
} from '@web/screens/notifications/model/notificationCopy';
import {
  appealCopy,
  measureDetailCopy,
  measureLabels,
  measureReasonLabels,
  reportDetailCopy,
} from '@web/screens/safety/model/safetyCopy';
import {
  appealDecisionCopy,
  inquiryDetailCopy,
  inquiryFormCopy,
} from '@web/screens/support/model/supportCopy';
import { inquiryPath, reportPath, servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page } from '@playwright/test';
import { loginOnScreen } from '../support/auth-accounts';
import { createOpsMember } from '../support/ops-members';
import { loginOperator } from '../support/ops-operators';
import {
  decideAppeal,
  joinSeason,
  memberId,
  sendReport,
  warnOnReport,
} from '../support/ops-sanctions';
import { expect, test } from '../support/ops-recording';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';

const REPORT_DETAIL = '프로필에 광고 글을 반복해서 올려요.';
const APPEAL = { subject: '경고를 다시 봐 주세요', body: '광고가 아니라 동아리 소개였어요.' };
const ANSWER = '다시 확인했지만 광고로 판단했어요.';

/** Opens the inbox and returns the row that says `line`. */
async function inboxRow(page: Page, line: string) {
  await page.goto(servicePaths.notifications);
  const row = page.getByRole('main').getByRole('link', { name: new RegExp(line, 'u') });
  await expect(row).toHaveCount(1);
  return row;
}

/** A report ends in a warning: the reporter is not told which measure it was, nor the warned member who reported. */
test('a report ends in a warning, and the warned member appeals it', async ({
  openRecordedContext,
}) => {
  test.setTimeout(120_000);
  const reporter = createOpsMember('reporter');
  const reported = createOpsMember('reported');
  joinSeason([reporter, reported], '같이 지낼 룸메이트를 찾아요.');

  const sender = await (await openRecordedContext('reporter', { baseURL: USER_WEB_URL })).newPage();
  await loginOnScreen(sender, reporter);
  const reportId = await sendReport(sender, {
    targetId: memberId(reported),
    reason: 'SPAM_OR_AD',
    detail: REPORT_DETAIL,
  });
  // The reporter's own report names the member they reported, and so does its notification (notification-inbox.md NI-R14).
  await expect(await inboxRow(sender, notificationKindLines.REPORT_RECEIVED)).toContainText(
    reported.nickname,
  );

  const receiver = await (
    await openRecordedContext('reported', { baseURL: USER_WEB_URL })
  ).newPage();
  await loginOnScreen(receiver, reported);
  await receiver.goto(servicePaths.notifications);
  await expect(receiver.getByText(notificationCopy.empty.title, { exact: true })).toBeVisible();

  const operator = await loginOperator(
    await openRecordedContext('operator', { baseURL: BACKOFFICE_WEB_URL }),
    'operator-support',
  );
  await warnOnReport(operator, reportId);

  const resolved = await inboxRow(sender, notificationKindLines.REPORT_RESOLVED);
  await expect(resolved).toContainText(reported.nickname);
  await expect(resolved).not.toContainText(measureLabels.WARNING);
  await resolved.click();
  await expect(sender).toHaveURL(new RegExp(`${reportPath(reportId)}$`, 'u'));
  const result = sender.getByRole('main');
  await expect(result).toContainText(reportDetailCopy.results.ACTION_TAKEN.title);
  await expect(result).not.toContainText(measureLabels.WARNING);

  const applied = await inboxRow(receiver, notificationKindLines.ENFORCEMENT_APPLIED);
  await expect(applied).not.toContainText(reporter.nickname);
  await applied.click();
  const measure = receiver.getByRole('main');
  await expect(measure).toContainText(measureLabels.WARNING);
  await expect(measure).toContainText(measureReasonLabels.SPAM_OR_AD);
  await expect(measure).toContainText(measureDetailCopy.basis);
  await expect(measure).not.toContainText(reporter.nickname);
  await expect(measure).not.toContainText(REPORT_DETAIL);

  await measure.getByRole('link', { name: appealCopy.write }).click();
  await receiver.getByLabel(inquiryFormCopy.subject, { exact: true }).fill(APPEAL.subject);
  await receiver.getByLabel(inquiryFormCopy.body, { exact: true }).fill(APPEAL.body);
  await receiver.getByRole('button', { name: inquiryFormCopy.appealSubmit, exact: true }).click();
  await expect(
    receiver.getByRole('status').filter({ hasText: inquiryDetailCopy.sent.appeal }),
  ).toBeVisible();
  // The notice comes up before the page moves on, so the id is read once the inquiry's own address is there.
  await expect(receiver).toHaveURL(new RegExp(`${servicePaths.inquiries}/(?!new)[^/]+$`, 'u'));
  const appealId = new URL(receiver.url()).pathname.split('/').at(-1)!;

  await decideAppeal(operator, appealId, 'UPHELD', ANSWER);

  await (await inboxRow(receiver, notificationKindLines.SUPPORT_APPEAL_RESOLVED)).click();
  await expect(receiver).toHaveURL(new RegExp(`${inquiryPath(appealId)}$`, 'u'));
  await expect(receiver.getByRole('main')).toContainText(appealDecisionCopy.title.UPHELD);
  await expect(receiver.getByRole('listitem').filter({ hasText: ANSWER })).toContainText(
    inquiryDetailCopy.sender.OPERATOR,
  );
});
