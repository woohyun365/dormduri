import type { Locator, Page } from '@playwright/test';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { loginCopy } from '@web/screens/auth/model/loginCopy';
import { emailCodeCopy } from '@web/screens/ui/model/emailCodeCopy';
import { loginOnScreen, type AuthE2eAccount } from '../support/auth-accounts';
import { queryRunSchema } from '../support/ops-database';
import { createOpsMember } from '../support/ops-members';
import { loginOperator } from '../support/ops-operators';
import { expect, test } from '../support/ops-recording';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';
import { markStubMail, stubMailCode } from '../support/stub-mail';

/**
 * What a member runs into on the user Web, the support operator reads and settles on the backoffice: each journey makes
 * the state on the member's screens and then follows the operator. The screens show what the operator needs; the audit
 * and the member's own change record are read from the run's schema.
 */
const memberSite = { baseURL: USER_WEB_URL };
const backoffice = { baseURL: BACKOFFICE_WEB_URL };
const OPERATOR = 'operator-support';
const WRONG_PASSWORD = 'not-the-password-1';
// packages/account/contract/src/auth/policy/constants.ts: the fifth wrong password locks the login for five minutes.
const LOGIN_FAILURE_LIMIT = 5;

type LookupKind = '학교 email' | '닉네임' | '코드 메일 받은 주소';

async function lookUp(page: Page, kind: LookupKind, value: string) {
  const form = page.getByRole('form', { name: '회원 찾기' });
  await form.getByLabel('찾을 값', { exact: true }).selectOption({ label: kind });
  await form.getByRole('textbox', { name: kind, exact: true }).fill(value);
  await form.getByLabel('열람 목적', { exact: true }).selectOption({ label: '문의 처리' });
  await form.getByRole('button', { name: '찾기', exact: true }).click();
}

/** The value beside a label of a card. */
function valueOf(card: Locator, label: string): Locator {
  return card
    .locator('dl > div')
    .filter({ has: card.page().getByText(label, { exact: true }) })
    .locator('dd');
}

function memberId({ email }: AuthE2eAccount): string {
  const [member] = queryRunSchema<{ id: string }>(
    'SELECT id FROM "UserAccount" WHERE "emailNormalized" = $1',
    [email.toLowerCase()],
  );
  return member!.id;
}

/** What the audit holds of the support operator and this member, the oldest first. */
function auditOf(userId: string) {
  return queryRunSchema<{ id: string; action: string; result: string; metadata: unknown }>(
    `SELECT event.id, event.action, event.result, event.metadata
       FROM "AdminAuditEvent" event
       JOIN "AdminAccount" operator ON operator.id = event."actorAccountId"
      WHERE event."targetType" = 'USER_ACCOUNT' AND event."targetId" = $1 AND operator."displayName" = $2
      ORDER BY event."occurredAt"`,
    [userId, OPERATOR],
  );
}

const MEMBER_VIEW = {
  action: 'TARGET_VIEW',
  result: 'SUCCEEDED',
  metadata: { purpose: 'SUPPORT_HANDLING' },
};

test('an operator finds a member by school email and by nickname, sees the account and the last login, and each lookup is audited', async ({
  openRecordedContext,
}) => {
  const member = createOpsMember('support-lookup');
  const memberPage = await (await openRecordedContext('member', memberSite)).newPage();
  await loginOnScreen(memberPage, member);

  const page = await loginOperator(await openRecordedContext('operator', backoffice), OPERATOR);
  await page.goto('/users');
  const id = memberId(member);
  const [times] = queryRunSchema<{ verified: string; joined: string; login: string }>(
    `SELECT to_char(member."emailVerifiedAt" AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') AS verified,
            to_char(member."createdAt" AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') AS joined,
            to_char(event."createdAt" AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS login
       FROM "UserAccount" member
       JOIN "AuthSecurityEvent" event ON event."targetUserId" = member.id AND event.type = 'LOGIN_SUCCESS'
      WHERE member.id = $1`,
    [id],
  );
  const account = page.getByRole('region', { name: member.nickname, exact: true });
  const expectMember = async () => {
    await expect(valueOf(account, '회원 id')).toHaveText(id);
    await expect(valueOf(account, '학교 email')).toHaveText(member.email);
    await expect(account.getByText('이용 중', { exact: true })).toBeVisible();
    await expect(valueOf(account, 'email 인증')).toHaveText(`${times!.verified} KST`);
    await expect(valueOf(account, '가입')).toHaveText(`${times!.joined} KST`);
    await expect(
      valueOf(page.getByRole('region', { name: '로그인', exact: true }), '마지막 로그인'),
    ).toHaveText(`${times!.login} KST`);
  };

  await lookUp(page, '학교 email', member.email);
  await expectMember();
  expect(auditOf(id)).toEqual([expect.objectContaining(MEMBER_VIEW)]);

  // The last result goes away when the next lookup starts, so the member on the screen is the answer to this one.
  await lookUp(page, '닉네임', member.nickname);
  await expect.poll(() => auditOf(id).length).toBe(2);
  await expectMember();
  expect(auditOf(id)).toEqual([
    expect.objectContaining(MEMBER_VIEW),
    expect.objectContaining(MEMBER_VIEW),
  ]);
});

test('an operator sees the reset code a member asked for, its mail and the request count, but neither the code nor the address', async ({
  openRecordedContext,
}) => {
  const member = createOpsMember('support-code');
  const context = await openRecordedContext('member', memberSite);
  // Two tabs with the address typed in, so the second request follows the first inside the wait between requests.
  const first = await context.newPage();
  const again = await context.newPage();
  for (const tab of [first, again]) {
    await tab.goto('/password-reset');
    await tab
      .getByRole('textbox', { name: emailCodeCopy.emailLabel, exact: true })
      .fill(member.email);
  }
  const mark = markStubMail();
  await first.getByRole('button', { name: emailCodeCopy.request }).click();
  await expect(
    first.getByRole('textbox', { name: emailCodeCopy.codeLabel, exact: true }),
  ).toBeVisible();
  await again.getByRole('button', { name: emailCodeCopy.request }).click();
  await expect(again.getByText(emailCodeCopy.notice['request-wait'].title)).toBeVisible();
  const code = await stubMailCode('reset', mark);

  const page = await loginOperator(await openRecordedContext('operator', backoffice), OPERATOR);
  await page.goto('/users');
  await lookUp(page, '코드 메일 받은 주소', member.email);
  // The refused request leaves no row: the member asked once as far as the record goes.
  const requests = page.getByRole('region', { name: '코드 메일 요청 기록' }).locator('tbody tr');
  await expect(requests).toHaveCount(1);
  await expect(requests.getByRole('cell').nth(1)).toHaveText('비밀번호 재설정');
  await expect(requests.getByRole('cell').nth(2)).toHaveText('보냄');
  await expect(requests.getByRole('cell').nth(3)).toHaveText('1');
  await expect(
    page.getByText('제한에 걸려 거절된 요청은 기록에 없고 요청 제한 표에만 반영됩니다.'),
  ).toBeVisible();
  const limit = page
    .getByRole('region', { name: '코드 메일 요청 제한' })
    .getByRole('row')
    .filter({ hasText: '비밀번호 재설정' });
  await expect(limit.getByRole('cell').nth(2)).toHaveText(/^1 \/ \d+$/u);
  await expect(limit.getByRole('cell').nth(3)).toHaveText('요청할 수 있음');

  const expectNoSecret = async () => {
    const shown = await page.locator('main').innerText();
    expect(shown).not.toContain(member.email);
    expect(shown).not.toMatch(new RegExp(`(?<!\\w)${code}(?!\\w)`, 'u'));
  };
  await expectNoSecret();

  await page.goto('/users/auth-events?days=7&type=VERIFICATION_CODE_REQUESTED');
  await expect(
    page
      .getByRole('region', { name: '인증 사건 목록' })
      .getByRole('cell', { name: '인증 code 요청', exact: true })
      .first(),
  ).toBeVisible();
  await expectNoSecret();
});

test('an operator sees that wrong passwords locked a member out, the time left and the failures', async ({
  openRecordedContext,
}) => {
  const member = createOpsMember('support-lock');
  // A failed login names no member, so the operator's record finds it by the address of the member's own logins.
  const known = await (await openRecordedContext('member', memberSite)).newPage();
  await loginOnScreen(known, member);
  const memberPage = await (await openRecordedContext('other-device', memberSite)).newPage();
  await memberPage.goto('/login');
  await memberPage
    .getByRole('textbox', { name: loginCopy.emailLabel, exact: true })
    .fill(member.email);
  for (let attempt = 1; attempt <= LOGIN_FAILURE_LIMIT; attempt += 1) {
    await memberPage
      .getByRole('textbox', { name: loginCopy.passwordLabel, exact: true })
      .fill(WRONG_PASSWORD);
    const answered = memberPage.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/auth/login',
    );
    await memberPage.getByRole('button', { name: loginCopy.submit, exact: true }).click();
    await answered;
    await expect(
      memberPage
        .getByRole('alert')
        .getByText(attempt < LOGIN_FAILURE_LIMIT ? loginCopy.invalidCredentials : loginCopy.locked),
    ).toBeVisible();
  }

  const page = await loginOperator(await openRecordedContext('operator', backoffice), OPERATOR);
  await page.goto('/users');
  await lookUp(page, '학교 email', member.email);
  const login = page.getByRole('region', { name: '로그인', exact: true });
  await expect(valueOf(login, '틀린 횟수')).toHaveText(`${LOGIN_FAILURE_LIMIT}번`);
  await expect(valueOf(login, '마지막으로 틀린 때')).toHaveText(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} KST$/u,
  );
  await expect(valueOf(login, '잠금')).toHaveText(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} KST까지 \([1-5]분 남음\)$/u,
  );
  const events = page.getByRole('region', { name: '인증 사건 기록' });
  await expect(events.getByRole('cell', { name: '로그인 잠금', exact: true })).toHaveCount(1);
  await expect(events.getByRole('cell', { name: '로그인 실패', exact: true })).toHaveCount(
    LOGIN_FAILURE_LIMIT,
  );
  await expect(
    page.getByRole('region', { name: member.nickname, exact: true }).getByText('이용 중'),
  ).toBeVisible();
});

test('an operator ends every session of a member: both devices reach the login screen, the account stays and the member logs in again', async ({
  openRecordedContext,
}) => {
  const member = createOpsMember('support-sessions');
  const id = memberId(member);
  const devices: Page[] = [];
  for (const name of ['device-1', 'device-2']) {
    const device = await (await openRecordedContext(name, memberSite)).newPage();
    await loginOnScreen(device, member);
    await expect(device.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
    devices.push(device);
  }

  const page = await loginOperator(await openRecordedContext('operator', backoffice), OPERATOR);
  await page.goto('/users');
  await lookUp(page, '학교 email', member.email);
  await page.getByRole('button', { name: '모든 접속 끝내기' }).click();
  const confirm = page.getByRole('alertdialog', { name: '모든 접속 끝내기' });
  await confirm.getByLabel('사유', { exact: true }).selectOption({ label: '회원 요청' });
  await confirm.getByRole('button', { name: '모든 접속 끝내기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '접속 2개를 끝냈습니다.' }),
  ).toBeVisible();

  for (const device of devices) {
    await device.goto('/account');
    await expect(device).toHaveURL(/\/login\?next=%2Faccount$/u);
  }
  await loginOnScreen(devices[0]!, member, { open: false });
  await expect(
    devices[0]!.getByRole('heading', { level: 1, name: arrivalCopy.title }),
  ).toBeVisible();

  const audit = auditOf(id);
  expect(audit).toEqual([
    expect.objectContaining(MEMBER_VIEW),
    expect.objectContaining({
      action: 'USER_SESSIONS_END',
      result: 'SUCCEEDED',
      metadata: { reason: 'MEMBER_REQUEST' },
    }),
  ]);
  const auditEventId = audit[1]!.id;
  expect(
    queryRunSchema(
      `SELECT type, "actorType", "operatorAuditEventId" FROM "AccountChangeEvent" WHERE "userId" = $1`,
      [id],
    ),
  ).toEqual([
    {
      type: 'SESSIONS_ENDED_BY_OPERATOR',
      actorType: 'ADMIN',
      operatorAuditEventId: auditEventId,
    },
  ]);

  // Read again: the account is as it was, and the change names the operator's audit event.
  await lookUp(page, '학교 email', member.email);
  await expect(
    page.getByRole('region', { name: member.nickname, exact: true }).getByText('이용 중'),
  ).toBeVisible();
  await page.getByRole('tab', { name: '변경 이력' }).click();
  const change = page.getByRole('region', { name: '계정 변경 이력' }).locator('tbody tr');
  await expect(change).toHaveCount(1);
  await expect(change).toContainText('운영자가 접속을 모두 끝냄');
  await expect(change).toContainText(`운영자(감사 ${auditEventId.slice(0, 8)})`);
});
