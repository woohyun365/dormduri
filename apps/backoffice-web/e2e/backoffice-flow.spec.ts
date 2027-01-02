import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page, type Response } from '@playwright/test';
import {
  createWithdrawalNotes,
  recordedNoteDeletions,
  withdrawalNoteId,
} from './support/member-feedback';
import { createMemberInquiry, recordedViews, writeAsMember } from './support/member-inquiries';
import {
  collegeChangesLeft,
  createMember,
  openSessions,
  recordedMemberViews,
  useUpCollegeChange,
} from './support/members';
import {
  accountStatus,
  createProfileReport,
  introHidden,
  notificationKinds,
  recordedReportViews,
  waitingWithdrawals,
  type ProfileReport,
} from './support/reports';
import { WITHDRAWN_MEMBER } from './support/retained-data';
import { totpCode } from './support/totp';
import {
  addVirtualAuthenticator,
  replaceVirtualAuthenticator,
  type VirtualAuthenticator,
} from './support/virtual-authenticator';

/**
 * Registration → login → access request → approval → audit against the real backoffice API, with
 * the owner on a platform passkey and the second operator on a security key, then the legal
 * documents (JSON import → edit → publish request → single-approver approval → comparison →
 * withdrawal), notices, FAQ articles, member inquiries answered and closed, the retained data of a withdrawn member
 * (lookup → request → approval → one opening → a refused second one), a member the case handling operator looks up and a
 * word that brings the nickname into review, a nickname replaced with a temporary one and put back, a report decided and the measures it took changed and taken back, and every other BFF route once (rejection,
 * cancellation, invitation revoke, deactivation, monthly review, credential reissue, recovery logins and a
 * recovery passkey, a password change and a password reset code), so each route meets the real API's status
 * and body. Every page is checked for CSP violations; the session cookie and the response headers are checked
 * on the real responses.
 */

const OWNER = {
  email: 'owner@backoffice.test',
  password: 'owner e2e password 2026',
  name: 'Owner',
};
const OPERATOR = {
  email: 'auditor@backoffice.test',
  password: 'auditor e2e password 2026',
  name: '감사 운영자',
};

const LEAVER = {
  email: 'leaver@backoffice.test',
  password: 'leaver e2e password 2026',
  name: '퇴직 운영자',
};

const OFFICER = {
  email: 'retention@backoffice.test',
  password: 'retention e2e password 2026',
  name: '보존 담당 운영자',
};

const CASE_OPERATOR = {
  email: 'cases@backoffice.test',
  password: 'cases e2e password 2026',
  name: '사건 처리 운영자',
};

const CONTENT_OPERATOR = {
  email: 'content@backoffice.test',
  password: 'content e2e password 2026',
  name: '콘텐츠 운영자',
};

/** Ended access notices (README §4): the login page's, and the console shell's without the last sentence. */
const CLOSED_SHELL_NOTICE =
  '이 접속은 끝났습니다. 다른 창에서 로그아웃했거나 역할·계정 상태가 바뀌었을 수 있습니다.';
const CLOSED_LOGIN_NOTICE = `${CLOSED_SHELL_NOTICE} 다시 로그인하세요.`;

/** BFF routes that answered 2xx in the flow, path ids replaced by `:id`. */
const reachedRoutes = new Set<string>();
// A path id is a segment of its own, inside the path or at its end (a legal draft save posts to the draft's path).
const UUID_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gu;
/** Next takes the title away for a moment on every move between pages; an accessibility check waits for it. */
const PAGE_TITLE = '돔두리 백오피스';
/** One of the first FAQ articles: its migration gave it a word id. */
const FIRST_FAQ = { id: 'support-signup-eligibility', question: '누가 가입할 수 있나요?' };

/** No accessibility violation on the page as it is now. */
async function accessible(page: Page) {
  await expect(page).toHaveTitle(PAGE_TITLE);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

function recordReachedRoute(response: Response) {
  const url = new URL(response.url());
  if (url.pathname.startsWith('/api/') && response.status() < 300) {
    reachedRoutes.add(url.pathname.replace(FIRST_FAQ.id, ':id').replace(UUID_SEGMENT, '/:id'));
  }
}

interface Operator {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly cspViolations: string[];
  authenticator: VirtualAuthenticator;
}

test.describe.configure({ mode: 'serial' });

let owner: Operator;
let operator: Operator;
let leaver: Operator | undefined;
let officer: Operator | undefined;
let caseOperator: Operator | undefined;
let contentOperator: Operator | undefined;
let report: ProfileReport | undefined;
let operatorCode: string;
let ownerTotpSecret: string;
let ownerRecoveryCode: string;

async function openOperator(
  browser: import('@playwright/test').Browser,
  transport: 'internal' | 'usb',
): Promise<Operator> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cspViolations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy/iu.test(message.text())) {
      cspViolations.push(message.text());
    }
  });
  page.on('response', recordReachedRoute);
  const authenticator = await addVirtualAuthenticator(context, page, transport);
  return { context, page, cspViolations, authenticator };
}

/** The CSP violations of a page opened after `openOperator`, collected the same way. */
function watchCspViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy/iu.test(message.text())) {
      violations.push(message.text());
    }
  });
  return violations;
}

async function register(
  { page }: Operator,
  code: string,
  password: string,
  { confirmTotp }: { readonly confirmTotp: boolean },
) {
  await page.goto('/register');
  await page.getByLabel('등록 코드', { exact: true }).fill(code);
  await page.getByRole('button', { name: '다음' }).click();
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByLabel('비밀번호 확인', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'passkey 만들고 등록' }).click();
  await expect(page.getByRole('list', { name: '복구 코드' }).getByRole('listitem')).toHaveCount(10);
  if (confirmTotp) {
    const secret = (await page.getByTestId('totp-secret').textContent())!.trim();
    ownerTotpSecret = secret;
    await page.getByLabel('인증 앱의 6자리 코드', { exact: true }).fill(totpCode(secret));
    await page.getByRole('button', { name: 'TOTP 확인' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'TOTP를 확인했습니다.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '시작하기' }).click();
  } else {
    await page.getByRole('button', { name: 'TOTP는 나중에 확인하고 시작하기' }).click();
  }
}

test.beforeAll(async ({ browser }) => {
  owner = await openOperator(browser, 'internal');
  operator = await openOperator(browser, 'usb');
});

test.afterEach(() => {
  expect(owner.cspViolations).toEqual([]);
  expect(operator.cspViolations).toEqual([]);
  expect(leaver?.cspViolations ?? []).toEqual([]);
  expect(officer?.cspViolations ?? []).toEqual([]);
  expect(caseOperator?.cspViolations ?? []).toEqual([]);
  expect(contentOperator?.cspViolations ?? []).toEqual([]);
});

test.afterAll(async () => {
  await owner?.context.close();
  await operator?.context.close();
  await leaver?.context.close();
  await officer?.context.close();
  await caseOperator?.context.close();
  await contentOperator?.context.close();
});

/**
 * A code the API has not used yet: the next 30-second step. The API accepts ±1 step and each step
 * once, so a login right after a confirmation with the current code still gets a fresh one.
 */
function nextTotpCode(secret: string): string {
  return totpCode(secret, Date.now() + 30_000);
}

async function loginWithPassword({ page }: Operator, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '다음' }).click();
}

/** The invitation drawer the accounts page title's `운영자 초대` opens. */
async function openInvite(page: Page) {
  await page.getByRole('button', { name: '운영자 초대' }).click();
  return page.getByRole('dialog', { name: '운영자 초대' });
}

/** The new request form, in the right drawer the page title's `새 요청` opens. */
async function openNewRequest(page: Page) {
  await page.getByRole('button', { name: '새 요청' }).click();
  const drawer = page.getByRole('dialog', { name: '새 요청' });
  return { drawer, form: drawer.getByRole('form', { name: '권한 요청 만들기' }) };
}

async function requestRole(
  { page }: Operator,
  kind: 'ROLE_GRANT' | 'ROLE_REVOKE',
  role:
    | 'OWNER'
    | 'AUDITOR'
    | 'LEGAL_EDITOR'
    | 'RETENTION_OFFICER'
    | 'SUPPORT_OPERATOR'
    | 'CONTENT_EDITOR',
  target: { readonly name: string; readonly email: string } = OPERATOR,
) {
  await page.goto('/access');
  const { drawer, form } = await openNewRequest(page);
  await form.getByLabel('종류', { exact: true }).selectOption(kind);
  await form
    .getByLabel('대상 운영자', { exact: true })
    .selectOption({ label: `${target.name} (${target.email})` });
  await form.getByLabel('역할', { exact: true }).selectOption(role);
  await drawer.getByRole('button', { name: '요청 만들기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '권한 요청을 만들었습니다.' }),
  ).toBeVisible();
  await expect(drawer).toHaveCount(0);
}

/**
 * Chooses the waiting request of this kind and role in the request list (master-detail) and returns its detail, a region
 * named by its heading `<kind> · <target>`; the decision form `요청 … 결정` and the cancel sit in it.
 */
async function choosePendingRequest(page: Page, kind: string, role: string) {
  await page
    .getByRole('list', { name: '요청 목록' })
    .getByRole('listitem')
    .filter({ hasText: kind })
    .filter({ hasText: role })
    .filter({ hasText: '대기' })
    .getByRole('button')
    .click();
  const detail = page.getByRole('region', { name: new RegExp(`^${kind} · `, 'u') });
  await expect(detail).toContainText(role);
  return detail;
}

test('the first owner registers with a platform passkey and confirms TOTP', async () => {
  const code = process.env.BACKOFFICE_E2E_BOOTSTRAP_CODE;
  expect(code, 'global setup issues the bootstrap code').toBeTruthy();
  await register(owner, code!, OWNER.password, { confirmTotp: true });
  await expect(
    owner.page.getByRole('heading', { name: `${OWNER.name}님, 안녕하세요` }),
  ).toBeVisible();

  const [cookie] = await owner.context.cookies();
  expect(cookie).toMatchObject({
    name: 'dormduri_bo_session',
    domain: 'localhost',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
    expires: -1,
  });
  expect(await owner.page.evaluate(() => document.cookie)).toBe('');

  const response = await owner.page.goto('/');
  const headers = response!.headers();
  expect(headers['content-security-policy']).toMatch(
    /^default-src 'self'; script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'$/u,
  );
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['cache-control']).toContain('no-store');
  const second = await owner.page.request.get('/');
  expect(second.headers()['content-security-policy']).not.toBe(headers['content-security-policy']);
});

test('the owner logs out and logs in again with password and passkey; an idle page sends nothing', async () => {
  const { page } = owner;
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '백오피스 로그인' })).toBeVisible();
  expect(await owner.context.cookies()).toEqual([]);

  await page.getByLabel('이메일', { exact: true }).fill(OWNER.email);
  await page.getByLabel('비밀번호', { exact: true }).fill(OWNER.password);
  await page.getByRole('button', { name: '다음' }).click();
  await page.getByRole('button', { name: 'passkey로 로그인' }).click();
  await expect(page.getByRole('heading', { name: `${OWNER.name}님, 안녕하세요` })).toBeVisible();

  // No poll and no prefetch: an open page must not keep the idle session alive (README §4). A
  // second page of the same session runs a fake clock past the 15-minute limit; every request it
  // sends after the first render is counted (a poll, a prefetch or any other fetch), and the idle
  // notice must come from the countdown alone.
  const idle = await owner.context.newPage();
  await idle.clock.install();
  await idle.goto('/');
  await expect(idle.getByRole('heading', { name: `${OWNER.name}님, 안녕하세요` })).toBeVisible();
  const requests: string[] = [];
  idle.on('request', (request) => {
    requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  // Exact: the home's `권한 요청 보기` link would match the menu item's name in part.
  await idle.getByRole('link', { name: '권한 요청', exact: true }).hover();
  await idle.clock.runFor(16 * 60 * 1000);
  await expect(
    idle.getByRole('alert').filter({ hasText: '15분 동안 활동이 없어 접속이 끝났습니다.' }),
  ).toBeVisible();
  expect(requests).toEqual([]);
  await idle.close();
});

test('the owner invites an operator who registers with a security key', async () => {
  const { page } = owner;
  await page.getByRole('link', { name: '운영자 계정' }).click();
  const drawer = await openInvite(page);
  await drawer
    .getByRole('form', { name: '운영자 초대' })
    .getByLabel('이메일', { exact: true })
    .fill(OPERATOR.email);
  await drawer
    .getByRole('form', { name: '운영자 초대' })
    .getByLabel('이름', { exact: true })
    .fill(OPERATOR.name);
  await drawer.getByRole('button', { name: '초대 코드 만들기' }).click();
  await expect(drawer).toHaveCount(0);
  operatorCode = (await page.getByTestId('invitation-code').textContent())!.trim();
  expect(operatorCode.length).toBeGreaterThanOrEqual(16);

  await register(operator, operatorCode, OPERATOR.password, { confirmTotp: false });
  await expect(
    operator.page.getByRole('heading', { name: `${OPERATOR.name}님, 안녕하세요` }),
  ).toBeVisible();
  await expect(operator.page.getByRole('link', { name: '감사 기록' })).toHaveCount(0);
});

/** A first publication in the shared import format, as the seed export command writes one (backoffice-api README §8). */
const AGE_NOTICE_IMPORT = {
  kind: 'AGE_14_OR_ABOVE_NOTICE',
  contentSchemaVersion: 1,
  title: '만 14세 이상 확인',
  summaryItems: [],
  sections: [{ type: 'paragraph', text: '만 14세 이상만 가입할 수 있습니다.' }],
  changeSummary: '첫 게시',
  noticeClass: 'INITIAL',
  consentRequired: false,
  proposedEffectiveDate: '2026-06-22',
};
const AGE_NOTICE = '만 14세 이상 확인';

/** The menu link of a legal screen (the page body may hold a `게시 요청 보기` link too). */
async function openLegal(page: Page, name: '문서 판' | '초안' | '게시 요청') {
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name, exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Saves the editor and asks for the publication; the page then reads the draft as waiting. */
async function saveAndRequestPublish(page: Page) {
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '초안을 저장했습니다.' })).toBeVisible();
  await page.getByRole('button', { name: '게시 승인 요청' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '게시 승인을 요청했습니다.' }),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: '제목', exact: true })).toBeDisabled();
}

/** The newest legal request is chosen when the requests page opens; returns its detail region. */
async function newestLegalRequest(page: Page, kind: '게시 요청' | '철회 요청') {
  await openLegal(page, '게시 요청');
  const detail = page.getByRole('region', { name: `${kind} · ${AGE_NOTICE}` });
  await expect(detail.getByText('대기', { exact: true })).toBeVisible();
  return detail;
}

/** Approves the chosen request as the only approver: the reading mark, the reason, a passkey when asked. */
async function selfApprove(detail: ReturnType<Page['getByRole']>, mark: string) {
  const decision = detail.getByRole('form', { name: /결정$/u });
  await expect(decision.getByRole('button', { name: '승인' })).toBeDisabled();
  await decision.getByRole('checkbox', { name: mark }).check();
  await decision
    .getByLabel('자기 승인 사유(필수)', { exact: true })
    .fill('승인 권한 운영자가 한 명뿐임');
  await decision.getByRole('button', { name: '승인' }).click();
  await expect(decision).toHaveCount(0);
  await expect(detail.getByText('자기 승인', { exact: true })).toBeVisible();
}

/** A version of the age notice in the documents overview, by its state. */
function ageNoticeVersion(page: Page, state: string) {
  return page
    .getByRole('region', { name: `${AGE_NOTICE} 판 목록` })
    .getByRole('row')
    .filter({ hasText: state });
}

/** A new draft from the version in effect, opened in the editor. */
async function newDraftFromCurrent(page: Page, changeSummary: string) {
  await openLegal(page, '문서 판');
  await ageNoticeVersion(page, '시행 중').getByRole('link').click();
  await page.getByRole('button', { name: '이 판으로 새 초안 만들기' }).click();
  const drawer = page.getByRole('dialog', { name: '이 판으로 새 초안' });
  await drawer.getByLabel('변경 요약', { exact: true }).fill(changeSummary);
  await drawer.getByRole('button', { name: '초안 만들기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '초안 편집' })).toBeVisible();
}

test('the owner requests the auditor role and approves it as the only approver', async () => {
  const { page } = owner;
  await page.getByRole('link', { name: '권한 요청', exact: true }).click();
  const { drawer, form } = await openNewRequest(page);
  await form.getByLabel('종류', { exact: true }).selectOption('ROLE_GRANT');
  await form
    .getByLabel('대상 운영자', { exact: true })
    .selectOption({ label: `${OPERATOR.name} (${OPERATOR.email})` });
  await form.getByLabel('역할', { exact: true }).selectOption('AUDITOR');
  await form.getByLabel('사유(선택)', { exact: true }).fill('월 점검 담당');
  await drawer.getByRole('button', { name: '요청 만들기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '권한 요청을 만들었습니다.' }),
  ).toBeVisible();

  const detail = await choosePendingRequest(page, '역할 부여', '감사 열람(auditor)');
  await expect(detail).toContainText(OPERATOR.name);
  const decision = detail.getByRole('form', { name: /결정$/u });
  await decision
    .getByLabel('자기 승인 사유(필수)', { exact: true })
    .fill('승인 권한 운영자가 한 명뿐임');
  await decision.getByRole('button', { name: '승인' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 승인했습니다.' })).toBeVisible();
  // The decided request stays chosen: once the page reads it again, its decision area is gone and it shows its status
  // and the self-approval mark.
  await expect(decision).toHaveCount(0);
  await expect(detail.getByText('승인', { exact: true })).toBeVisible();
  await expect(detail.getByText('자기 승인', { exact: true })).toBeVisible();
});

test('the operator, now an auditor, finds the approval in the audit list', async () => {
  const { page } = operator;
  await page.goto('/');
  await page.getByRole('link', { name: '감사 기록' }).click();
  const table = page.getByRole('table', { name: '관리자 감사 기록, 최신순' });
  await expect(
    table.getByRole('row').filter({ hasText: '권한 요청 승인' }).filter({ hasText: '자기 승인' }),
  ).toHaveCount(1);
  // Two role grants: the bootstrap owner's (system actor) and the approved auditor's (operator actor).
  const grants = table.getByRole('row').filter({ hasText: '역할 부여' });
  await expect(grants).toHaveCount(2);
  await expect(grants.filter({ hasText: 'system' })).toHaveCount(1);
  // The other grant's actor is an operator account, read by its short id (no actor kind before it).
  const actorColumn = (await table.getByRole('columnheader').allTextContents()).indexOf('행위자');
  expect(actorColumn).toBeGreaterThan(-1);
  const operatorGrant = grants.filter({ hasNotText: 'system' });
  await expect(operatorGrant).toHaveCount(1);
  await expect(operatorGrant.getByRole('cell').nth(actorColumn)).toHaveText(/^[0-9a-f]{8}$/u);
  // The auditor reads actors by id; names come with the account list, which needs the owner role.
  await expect(table).not.toContainText(OWNER.name);

  await accessible(page);
});

test('the owner imports, edits and publishes a legal document as the only approver, then withdraws a revision', async () => {
  const { page } = owner;
  // JSON import → edit → publish request → single-approver approval of the first publication (no comparison).
  await openLegal(page, '초안');
  await page.getByRole('button', { name: 'JSON 파일로 초안 만들기' }).click();
  const importDrawer = page.getByRole('dialog', { name: 'JSON 파일로 초안 만들기' });
  await importDrawer.getByLabel('가져올 JSON 파일').setInputFiles({
    name: 'age-14-or-above-notice-2026-06-22.import.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(AGE_NOTICE_IMPORT)),
  });
  await importDrawer.getByRole('button', { name: '초안 만들기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '초안 편집' })).toBeVisible();
  await page.getByRole('button', { name: '문단 더하기' }).click();
  await page
    .getByRole('group', { name: '본문 2 · 문단' })
    .getByLabel('문단', { exact: true })
    .fill('만 14세 미만은 보호자 동의를 받아도 가입할 수 없습니다.');
  await saveAndRequestPublish(page);

  const first = await newestLegalRequest(page, '게시 요청');
  await expect(first).toContainText('앞 판이 없어 대조표가 없습니다.');
  await expect(first.getByRole('article', { name: '본문 전체' })).toContainText(
    '보호자 동의를 받아도',
  );
  await selfApprove(first, '본문 전체와 고지 등급·시행일을 확인했습니다');
  await openLegal(page, '문서 판');
  await expect(ageNoticeVersion(page, '시행 중')).toHaveCount(1);

  // A general revision from the version in effect, approved with its comparison.
  await newDraftFromCurrent(page, '보호자 동의 문장을 다듬습니다.');
  await page
    .getByRole('group', { name: '본문 2 · 문단' })
    .getByLabel('문단', { exact: true })
    .fill('만 14세 미만은 가입할 수 없습니다.');
  await saveAndRequestPublish(page);
  const revision = await newestLegalRequest(page, '게시 요청');
  await expect(revision.getByRole('table', { name: '조항 대조표' })).toContainText('바뀜');
  await selfApprove(revision, '대조표와 고지 등급·시행일을 확인했습니다');

  // The scheduled revision is withdrawn through its own request and decision.
  await openLegal(page, '문서 판');
  await ageNoticeVersion(page, '시행 예정').getByRole('link').click();
  await page.getByRole('button', { name: '철회 요청' }).click();
  const confirm = page.getByRole('alertdialog', { name: '철회 요청' });
  await confirm.getByLabel('철회 사유(선택)', { exact: true }).fill('시행일을 다시 정함');
  await confirm.getByRole('button', { name: '철회 요청 만들기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '철회 요청을 만들었습니다.' }),
  ).toBeVisible();
  const withdrawal = await newestLegalRequest(page, '철회 요청');
  await selfApprove(withdrawal, '대조표와 고지 등급·시행일을 확인했습니다');
  await openLegal(page, '문서 판');
  await expect(ageNoticeVersion(page, '철회')).toHaveCount(1);
  await expect(ageNoticeVersion(page, '시행 예정')).toHaveCount(0);

  // A request the requester cancels returns its draft to editing, and a left draft is discarded.
  await newDraftFromCurrent(page, '취소할 개정');
  const draftUrl = page.url();
  await page.getByRole('button', { name: '게시 승인 요청' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '게시 승인을 요청했습니다.' }),
  ).toBeVisible();
  const cancelled = await newestLegalRequest(page, '게시 요청');
  await cancelled.getByRole('button', { name: '요청 취소' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 취소했습니다.' })).toBeVisible();
  await accessible(page);
  await page.goto(draftUrl);
  await page.getByRole('button', { name: '초안 버리기' }).click();
  await page
    .getByRole('alertdialog', { name: '초안 버리기' })
    .getByRole('button', { name: '버리기' })
    .click();
  await expect(page.getByRole('status').filter({ hasText: '초안을 버렸습니다.' })).toBeVisible();
});

/** The menu's notices page, with the notice's row in the list. */
async function noticeRow(page: Page, title: string) {
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '공지', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: '공지', exact: true })).toBeVisible();
  return page.getByRole('row').filter({ hasText: title });
}

/** A `datetime-local` value of Korean time so many days ahead. */
function kstDaysAhead(days: number): string {
  return new Date(Date.now() + (days * 24 + 9) * 60 * 60 * 1000).toISOString().slice(0, 16);
}

test('the owner writes, publishes, changes and withdraws a notice, then schedules a copy and discards it', async () => {
  const { page } = owner;
  const result = (text: string) => page.getByRole('status').filter({ hasText: text });
  const confirmIn = (dialog: string, name: string) =>
    page.getByRole('alertdialog', { name: dialog }).getByRole('button', { name }).click();
  const title = page.getByRole('textbox', { name: '제목', exact: true });

  // A draft, saved again, then published now.
  await expect(await noticeRow(page, '알림 지연')).toHaveCount(0);
  await page.getByRole('button', { name: '새 공지 쓰기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '새 공지' })).toBeVisible();
  await title.fill('알림 지연 안내');
  await page.getByLabel('요약', { exact: true }).fill('알림이 늦을 수 있습니다.');
  await page.getByLabel('본문', { exact: true }).fill('채팅은 정상입니다.\n알림만 늦습니다.');
  await page.getByLabel('중요도', { exact: true }).selectOption('WARNING');
  await page.getByRole('button', { name: '초안 저장' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '공지 초안' })).toBeVisible();
  await page.getByLabel('요약', { exact: true }).fill('알림이 몇 분 늦을 수 있습니다.');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(result('초안을 저장했습니다.')).toBeVisible();
  await page.getByRole('button', { name: '지금 게시' }).click();
  await confirmIn('지금 게시', '게시하기');
  await expect(result('공지를 게시했습니다.')).toBeFocused();

  // Changed in place while live, then withdrawn.
  await title.fill('알림 지연을 고쳤습니다');
  await page.getByRole('button', { name: '게시한 공지 고치기' }).click();
  await expect(result('공지를 고쳤습니다.')).toBeVisible();
  await accessible(page);
  await expect(await noticeRow(page, '알림 지연을 고쳤습니다')).toContainText('게시 중');
  await page.getByRole('link', { name: '알림 지연을 고쳤습니다' }).click();
  await page.getByRole('button', { name: '공지 내리기' }).click();
  await confirmIn('공지 내리기', '내리기');
  await expect(result('공지를 내렸습니다.')).toBeFocused();
  await expect(title).toBeDisabled();

  // Its text starts a new draft, which is scheduled, cancelled and discarded.
  await page.getByRole('link', { name: '이 내용으로 새 초안 만들기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '새 공지' })).toBeVisible();
  await expect(title).toHaveValue('알림 지연을 고쳤습니다');
  await title.fill('점검 예고');
  await page.getByLabel('게시 시작(KST)', { exact: true }).fill(kstDaysAhead(2));
  await page.getByRole('button', { name: '초안 저장' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '공지 초안' })).toBeVisible();
  await page.getByRole('button', { name: '게시 예약' }).click();
  await confirmIn('게시 예약', '예약하기');
  await expect(result('공지를 예약했습니다.')).toBeFocused();
  await page.getByRole('button', { name: '예약 취소' }).click();
  await expect(result('예약을 취소했습니다.')).toBeFocused();
  await page.getByRole('button', { name: '초안 버리기' }).click();
  await confirmIn('초안 버리기', '버리기');
  await expect(page.getByRole('heading', { level: 1, name: '공지', exact: true })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: '점검 예고' })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: '알림 지연을 고쳤습니다' })).toContainText(
    '내림',
  );
});

test('the owner changes a first FAQ article, and writes, publishes and takes down a new one', async () => {
  const { page } = owner;
  const menu = page.getByRole('navigation', { name: '백오피스 메뉴' });
  const list = page.getByRole('heading', { level: 1, name: 'FAQ', exact: true });
  const articles = page.getByRole('region', { name: 'FAQ 목록' });
  const result = (text: string) => page.getByRole('status').filter({ hasText: text });
  const question = page.getByRole('textbox', { name: '질문', exact: true });
  const confirmIn = (dialog: string, name: string) =>
    page.getByRole('alertdialog', { name: dialog }).getByRole('button', { name }).click();

  // A first article is published already: members read its change.
  await menu.getByRole('link', { name: 'FAQ', exact: true }).click();
  await expect(articles.getByRole('row')).toHaveCount(12);
  await accessible(page);
  await articles.getByRole('link', { name: FIRST_FAQ.question }).click();
  await expect(question).toHaveValue(FIRST_FAQ.question);
  await question.fill('재학생이면 누구나 가입할 수 있나요?');

  // The browser's back asks before it drops the change. `page.goBack()` waits for a move the page stopped.
  const back = () => page.evaluate(() => window.history.back());
  await question.click();
  await back();
  const leaving = page.getByRole('alertdialog', { name: '저장하지 않은 변경' });
  await leaving.getByRole('button', { name: '닫기' }).click();
  // The closed dialog leaves the page a moment later; a back within it would find the old one.
  await expect(page.locator('#unsaved-leave')).toHaveCount(0);
  await expect(question).toHaveValue('재학생이면 누구나 가입할 수 있나요?');
  await back();
  await leaving.getByRole('button', { name: '저장하지 않고 떠나기' }).click();
  await expect(articles).toBeVisible();
  await articles.getByRole('link', { name: FIRST_FAQ.question }).click();
  await question.fill('재학생이면 누구나 가입할 수 있나요?');
  await page.getByRole('button', { name: '게시한 FAQ 고치기' }).click();
  await expect(result('FAQ를 고쳤습니다.')).toBeVisible();
  await accessible(page);

  // A new article: a draft without a place, placed, published and taken down.
  await menu.getByRole('link', { name: 'FAQ', exact: true }).click();
  await expect(articles).toContainText('재학생이면 누구나 가입할 수 있나요?');
  await page.getByRole('button', { name: '새 FAQ 쓰기' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '새 FAQ' })).toBeVisible();
  await question.fill('매칭을 취소할 수 있나요?');
  await page.getByLabel('답', { exact: true }).fill('수락하기 전에는 거둘 수 있어요.');
  await page.getByLabel('분류', { exact: true }).selectOption({ label: '매칭' });
  await page.getByRole('button', { name: '초안 저장' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'FAQ 초안' })).toBeVisible();
  await expect(page.getByRole('button', { name: '게시', exact: true })).toBeDisabled();
  await page.getByLabel('고객센터 순서', { exact: true }).fill('45');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(result('초안을 저장했습니다.')).toBeVisible();
  await page.getByRole('button', { name: '게시', exact: true }).click();
  await confirmIn('FAQ 게시', '게시하기');
  await expect(result('FAQ를 게시했습니다.')).toBeFocused();
  await expect(list).toBeVisible();
  await page.getByRole('button', { name: 'FAQ 내리기' }).click();
  await confirmIn('FAQ 내리기', '내리기');
  await expect(result('FAQ를 내렸습니다.')).toBeFocused();
  await menu.getByRole('link', { name: 'FAQ', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'FAQ 상태' })
    .getByRole('link', { name: '초안', exact: true })
    .click();
  await expect(articles.getByRole('row')).toHaveCount(2);
  await expect(articles).toContainText('매칭을 취소할 수 있나요?');
});

test('the owner reads the product metrics, and makes a promotion link and ends it', async () => {
  const { page } = owner;
  const menu = page.getByRole('navigation', { name: '백오피스 메뉴' });
  const links = page.getByRole('region', { name: '만든 링크' });

  // Nothing is counted in this database yet: the page still answers for every period and campus.
  await menu.getByRole('link', { name: '제품 분석', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: '제품 분석' })).toBeVisible();
  await page
    .getByRole('navigation', { name: '기간' })
    .getByRole('link', { name: '이번 시즌', exact: true })
    .click();
  await expect(page).toHaveURL(/\/insights\/metrics\?range=SEASON$/u);
  await expect(page.getByRole('region', { name: '세는 방법' })).toBeVisible();
  await accessible(page);

  await menu.getByRole('link', { name: '홍보 링크', exact: true }).click();
  await expect(page.getByText('만든 홍보 링크가 없습니다.')).toBeVisible();
  await page.getByRole('button', { name: '링크 만들기' }).click();
  await page.getByLabel('이름', { exact: true }).fill('기숙사 포스터');
  await page.getByLabel('경로', { exact: true }).selectOption({ label: '포스터·전단' });
  await page.getByLabel('열릴 화면', { exact: true }).selectOption({ value: 'SIGNUP' });
  await page.getByLabel('링크에 붙는 이름', { exact: true }).fill('dorm');
  await page.getByRole('button', { name: '만들기', exact: true }).click();
  const made = page.getByRole('dialog', { name: '기숙사 포스터' });
  await expect(made.getByRole('img', { name: '기숙사 포스터 링크의 QR' })).toBeVisible();
  await accessible(page);

  await made.getByRole('button', { name: '링크 끝내기' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '링크 끝내기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: "'기숙사 포스터' 링크를 끝냈습니다." }),
  ).toBeFocused();
  await expect(links.getByRole('row').filter({ hasText: '기숙사 포스터' })).toContainText('끝냄');
  await accessible(page);
});

test('the owner answers and closes member inquiries, and reads one again only when it moved', async () => {
  const { page } = owner;
  const inquiry = await createMemberInquiry('결과 화면이 비어 있어요', '매칭 결과가 안 보입니다.');
  const other = await createMemberInquiry('이미 풀렸어요', '다시 하니 됩니다.');
  const menu = page.getByRole('navigation', { name: '백오피스 메뉴' });
  const row = (id: string) => page.getByRole('row').filter({ hasText: id.slice(0, 8) });
  const list = page.getByRole('heading', { level: 1, name: '문의', exact: true });
  const result = (text: string) => page.getByRole('status').filter({ hasText: text });
  const thread = page.getByRole('region', { name: '답변과 추가 문의' }).getByRole('listitem');
  const answer = page.getByRole('textbox', { name: '회원에게 보낼 답변' });

  // The list names no title; opening the inquiry is the one recorded view.
  await menu.getByRole('link', { name: '문의', exact: true }).click();
  await expect(row(inquiry.id)).toContainText('1시간');
  await expect(page.getByText('결과 화면이 비어 있어요')).toHaveCount(0);
  expect(await recordedViews(inquiry)).toBe(0);
  await row(inquiry.id).getByRole('link').click();
  await expect(page.getByRole('heading', { name: '결과 화면이 비어 있어요' })).toBeVisible();
  await expect(page.getByRole('group', { name: '문의 본문' })).toHaveText(
    '매칭 결과가 안 보입니다.',
  );
  await expect(thread).toHaveCount(0);
  await answer.fill('고쳤습니다. 다시 열어 주세요.');
  await page.getByRole('button', { name: '답변 보내기' }).click();
  await expect(result('답변을 보냈습니다.')).toBeFocused();
  await expect(thread).toHaveCount(1);
  await expect(thread.nth(0)).toContainText(`운영자 ${OWNER.name}`);
  expect(await recordedViews(inquiry)).toBe(1);

  // The browser's back and forward show what the answer left, not the pages kept from before it.
  await page.goBack();
  await expect(list).toBeVisible();
  await expect(row(other.id)).toBeVisible();
  await expect(row(inquiry.id)).toHaveCount(0);
  await page.goForward();
  await expect(thread).toHaveCount(1);
  await expect(thread.nth(0)).toContainText('고쳤습니다. 다시 열어 주세요.');
  await expect.poll(() => recordedViews(inquiry)).toBe(2);

  // The member writes while the operator does: nothing is sent, the new text shows and the answer stays.
  await answer.fill('더 필요한 것이 있으면 알려 주세요.');
  await writeAsMember(inquiry, '이제 보여요. 고맙습니다.');
  await page.getByRole('button', { name: '답변 보내기' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '문의에 새 내용이 있어 보내지 않았습니다.',
  );
  await expect(thread).toHaveCount(2);
  await expect(thread.nth(1)).toContainText('이제 보여요. 고맙습니다.');
  await expect(answer).toHaveValue('더 필요한 것이 있으면 알려 주세요.');
  await accessible(page);
  await page.getByLabel('보낸 뒤 상태', { exact: true }).selectOption({ label: '닫힘' });
  await page.getByRole('button', { name: '답변 보내기' }).click();
  await page
    .getByRole('alertdialog', { name: '문의 닫기' })
    .getByRole('button', { name: '보내고 닫기' })
    .click();
  await expect(result('답변을 보내고 문의를 닫았습니다.')).toBeFocused();
  await expect(thread).toHaveCount(3);
  await expect(answer).toHaveCount(0);

  // The other one stays open while its member writes: the text shows by itself, and only that read is one more view.
  await page.getByRole('link', { name: '답할 문의 보기' }).click();
  const checked = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/support/tickets/${other.id}/state`,
  );
  await row(other.id).getByRole('link').click();
  await checked;
  expect(await recordedViews(other)).toBe(1);
  await writeAsMember(other, '닫아 주셔도 됩니다.');
  await expect(thread).toHaveCount(1, { timeout: 15_000 });
  await expect(thread.nth(0)).toContainText('새 글');
  expect(await recordedViews(other)).toBe(2);
  await accessible(page);
  await page.getByRole('button', { name: '새 글 1건 보기' }).click();
  await expect(thread.nth(0)).toBeFocused();
  await page.getByRole('button', { name: '새로고침' }).click();
  await expect.poll(() => recordedViews(other)).toBe(3);

  // It is closed without an answer.
  await page.getByRole('button', { name: '답변 없이 닫기' }).click();
  await page
    .getByRole('alertdialog', { name: '문의 닫기' })
    .getByRole('button', { name: '문의 닫기' })
    .click();
  await expect(result('문의를 닫았습니다.')).toBeFocused();
  await menu.getByRole('link', { name: '문의', exact: true }).click();
  await expect(page.getByText('답할 문의가 없습니다.')).toBeVisible();
  await accessible(page);
});

/** 대상 찾기 by the member's email, up to the table of what it found. */
async function findWithdrawnMember(page: Page) {
  await page.goto('/retention');
  const lookup = page.getByRole('form', { name: '대상 찾기' });
  await lookup.getByRole('textbox', { name: '탈퇴 회원 이메일' }).fill(WITHDRAWN_MEMBER.email);
  await lookup.getByRole('button', { name: '찾기' }).click();
  const identities = page.getByRole('region', { name: '식별 정보 표' });
  await expect(identities.getByRole('row')).toHaveCount(2);
  return identities;
}

/** The identifier of the member, asked for with its email field. */
async function requestIdentity(page: Page) {
  const identities = await findWithdrawnMember(page);
  await identities.getByRole('checkbox').check();
  const form = page.getByRole('form', { name: '열람 요청' });
  await form.getByLabel('사유', { exact: true }).selectOption('REPORT_REVIEW');
  await form.getByLabel('근거 문서 번호', { exact: true }).fill('REPORT-20261120-12');
  await form.getByRole('checkbox', { name: '이메일' }).check();
  await form.getByRole('button', { name: '열람 요청 보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 보냈습니다.' })).toBeVisible();
}

test('the retention officer requests retained messages, the owner approves, and they open once', async ({
  browser,
}) => {
  const { page: ownerPage } = owner;
  await ownerPage.goto('/accounts');
  const drawer = await openInvite(ownerPage);
  const invite = drawer.getByRole('form', { name: '운영자 초대' });
  await invite.getByLabel('이메일', { exact: true }).fill(OFFICER.email);
  await invite.getByLabel('이름', { exact: true }).fill(OFFICER.name);
  await drawer.getByRole('button', { name: '초대 코드 만들기' }).click();
  const code = (await ownerPage.getByTestId('invitation-code').textContent())!.trim();
  officer = await openOperator(browser, 'usb');
  const { page } = officer;
  await register(officer, code, OFFICER.password, { confirmTotp: false });
  await expect(page.getByRole('heading', { name: `${OFFICER.name}님, 안녕하세요` })).toBeVisible();

  await requestRole(owner, 'ROLE_GRANT', 'RETENTION_OFFICER', OFFICER);
  const grant = (
    await choosePendingRequest(ownerPage, '역할 부여', '보존 정보 담당(retention-officer)')
  ).getByRole('form', { name: /결정$/u });
  await grant.getByLabel('자기 승인 사유(필수)', { exact: true }).fill('보존 담당을 둠');
  await grant.getByRole('button', { name: '승인' }).click();
  await expect(
    ownerPage.getByRole('status').filter({ hasText: '요청을 승인했습니다.' }),
  ).toBeVisible();

  const identities = await findWithdrawnMember(page);
  expect(page.url()).not.toContain('withdrawn');
  await identities.getByRole('button', { name: /의 보관 기록 보기$/u }).click();
  await page.getByRole('button', { name: '보관 기록 찾기' }).click();
  const objects = page.getByRole('region', { name: '보관 기록 표' });
  await expect(objects.getByRole('checkbox')).toHaveCount(WITHDRAWN_MEMBER.messages.length);
  for (const checkbox of await objects.getByRole('checkbox').all()) await checkbox.check();
  await accessible(page);
  const form = page.getByRole('form', { name: '열람 요청' });
  await form.getByLabel('사유', { exact: true }).selectOption('LAW_ENFORCEMENT_REQUEST');
  await form.getByLabel('근거 문서 번호', { exact: true }).fill('2026-수사협조-0147');
  await form.getByRole('checkbox', { name: '파일로 내려받기 포함' }).check();
  await form.getByRole('button', { name: '열람 요청 보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 보냈습니다.' })).toBeVisible();

  // The approver finds it on the home, and judges it by the kinds and counts: they cannot look the targets up.
  await ownerPage.goto('/');
  await ownerPage.getByRole('link', { name: '열람 요청 보기' }).click();
  await expect(ownerPage.getByRole('link', { name: '대상 찾기' })).toHaveCount(0);
  const request = ownerPage.getByRole('region', { name: /^보존 정보 열람/u });
  await expect(request).toContainText(`채팅 메시지 ${WITHDRAWN_MEMBER.messages.length}건`);
  await expect(request).toContainText('2026-수사협조-0147');
  await request.getByRole('button', { name: '승인', exact: true }).click();
  await expect(
    ownerPage.getByRole('status').filter({ hasText: '요청을 승인했습니다.' }),
  ).toBeVisible();

  // The same request in a second tab, drawn before the opening. The menu link leaves a page of the app to go back to.
  await page.goto('/retention');
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '열람 요청', exact: true })
    .click();
  const second = await officer.context.newPage();
  const secondCspViolations = watchCspViolations(second);
  await second.goto('/retention/requests');
  await expect(second.getByRole('button', { name: '보존 정보 열기' })).toBeEnabled();

  const open = async (target: Page) => {
    await target.getByRole('button', { name: '보존 정보 열기' }).click();
    const confirm = target.getByRole('alertdialog', { name: '보존 정보 열기' });
    await confirm.getByRole('button', { name: '열기', exact: true }).click();
  };
  const opened = page.waitForResponse((response) => /\/open$/u.test(response.url()));
  await open(page);
  expect((await opened).headers()['cache-control']).toBe('no-store');
  const result = page.getByRole('region', { name: /^열람 결과/u });
  for (const message of WITHDRAWN_MEMBER.messages) await expect(result).toContainText(message);
  await expect(result).toContainText(`열람 ${OFFICER.name} · `);
  // The request is spent.
  const detail = page.getByRole('region', { name: /^보존 정보 열람/u });
  await expect(detail.getByText('열람함', { exact: true })).toBeVisible();
  await accessible(page);
  const downloading = page.waitForEvent('download');
  await result.getByRole('button', { name: '파일로 내려받기' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^retention-[0-9a-f]{8}-\d{8}-\d{6}\.json$/u);
  await expect(result).toBeVisible();

  // The other tab still offers the opening; the API refuses the second one and the screen says why.
  await open(second);
  await expect(
    second
      .getByRole('alert')
      .filter({ hasText: '이미 연 요청입니다. 다시 보려면 새로 요청하세요.' }),
  ).toBeVisible();
  await expect(second.getByRole('region', { name: /^열람 결과/u })).toHaveCount(0);
  expect(secondCspViolations).toEqual([]);
  await second.close();

  // The browser's reload and back ask before they take the result away.
  const question = page.waitForEvent('dialog');
  const reload = page.evaluate(() => window.location.reload());
  await (await question).dismiss();
  await reload;
  await expect(result).toBeVisible();
  const leaving = page.getByRole('alertdialog', { name: '열람 결과를 닫습니다' });
  await page.evaluate(() => window.history.back());
  await leaving.getByRole('button', { name: '닫기' }).click();
  // Closed first, and gone once its close event ran.
  await expect(page.locator('#unsaved-leave')).toHaveCount(0);
  await expect(result).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/retention/requests');

  // Leaving takes it away for good: the page the browser kept from before the opening reads the request again.
  await page.evaluate(() => window.history.back());
  await leaving.getByRole('button', { name: '결과를 버리고 떠나기' }).click();
  await expect(page.getByRole('heading', { name: '대상 찾기', level: 1 })).toBeVisible();
  await page.goForward();
  await expect(detail.getByText('열람함', { exact: true })).toBeVisible();
  await expect(result).toHaveCount(0);
  await expect(page.getByRole('button', { name: '보존 정보 열기' })).toHaveCount(0);
});

test('the owner rejects a request for retained data with a code and the officer cancels the next', async () => {
  const { page: ownerPage } = owner;
  const { page } = officer!;
  await requestIdentity(page);
  await ownerPage.goto('/retention/requests?status=PENDING');
  const detail = ownerPage.getByRole('region', { name: /^보존 정보 열람/u });
  await detail
    .getByLabel('거절 사유(거절할 때 필수)', { exact: true })
    .selectOption('EVIDENCE_NOT_CONFIRMED');
  await detail.getByRole('button', { name: '거절', exact: true }).click();
  await expect(
    ownerPage.getByRole('status').filter({ hasText: '요청을 거절했습니다.' }),
  ).toBeVisible();
  await expect(detail).toContainText('근거 문서를 확인하지 못함');

  await requestIdentity(page);
  await page.goto('/retention/requests?status=PENDING');
  await page.getByRole('button', { name: '요청 취소' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 취소했습니다.' })).toBeVisible();
});

test('the retention officer keeps a member under a legal hold and releases it, each after an approval', async () => {
  const { page: ownerPage } = owner;
  const { page } = officer!;
  const identities = await findWithdrawnMember(page);
  await identities.getByRole('checkbox').check();
  await page.getByRole('radio', { name: '보존 걸기' }).check();
  const place = page.getByRole('form', { name: '보존 걸기 요청' });
  await place.getByLabel('보존 사유', { exact: true }).selectOption('LEGAL_HOLD');
  await place.getByLabel('법적 보존 종류', { exact: true }).selectOption('LAW_ENFORCEMENT_REQUEST');
  await place.getByLabel('근거 문서 번호', { exact: true }).fill('2026-수사협조-0201');
  await place.getByRole('button', { name: '보존 요청 보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 보냈습니다.' })).toBeVisible();

  const approve = async (name: string) => {
    await ownerPage.goto('/');
    await ownerPage.getByRole('link', { name: '보존 요청 보기' }).click();
    const request = ownerPage.getByRole('region', { name });
    await request.getByRole('button', { name: '승인', exact: true }).click();
    await expect(
      ownerPage.getByRole('status').filter({ hasText: '요청을 승인했습니다.' }),
    ).toBeVisible();
  };
  await approve('보존 걸기 요청');

  // The hold is in force with the approval, over everything retained for the member.
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '보존 목록', exact: true })
    .click();
  const held = `식별 정보 1건, 보관 기록 ${WITHDRAWN_MEMBER.messages.length}건`;
  const hold = page.getByRole('region', { name: held });
  await expect(hold).toContainText('법적 보존(수사기관 요청)');
  await expect(hold).toContainText('기한 없음');
  await accessible(page);

  await hold.getByRole('button', { name: '보존 풀기 요청' }).click();
  const release = hold.getByRole('form', { name: '보존 풀기 요청' });
  await release.getByLabel('푸는 사유', { exact: true }).selectOption('LEGAL_HOLD_LIFTED');
  await release.getByLabel('근거 문서 번호', { exact: true }).fill('2026-수사종결-0012');
  await release.getByRole('button', { name: '요청 보내기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 보냈습니다.' })).toBeVisible();
  // One request at a time: the hold points at the open one instead of offering another.
  await expect(hold.getByText('이 보존에는 승인을 기다리는 풀기 요청이 있습니다.')).toBeVisible();
  await expect(hold.getByRole('button', { name: '계속 보존 요청' })).toHaveCount(0);

  await approve('보존 풀기 요청');
  await page.goto('/retention/holds');
  await expect(page.getByText('걸려 있는 보존이 없습니다.')).toBeVisible();
  await page.goto('/retention/holds?view=requests');
  await expect(page.getByRole('list', { name: '전체 요청' }).getByText('반영됨')).toHaveCount(2);
});

/** The owner invites `who`, who registers with a security key, and gives the role as the only approver. */
async function addOperator(
  browser: import('@playwright/test').Browser,
  who: { readonly email: string; readonly password: string; readonly name: string },
  role: 'SUPPORT_OPERATOR' | 'CONTENT_EDITOR',
  roleLabel: string,
): Promise<Operator> {
  const { page } = owner;
  await page.goto('/accounts');
  const drawer = await openInvite(page);
  const invite = drawer.getByRole('form', { name: '운영자 초대' });
  await invite.getByLabel('이메일', { exact: true }).fill(who.email);
  await invite.getByLabel('이름', { exact: true }).fill(who.name);
  await drawer.getByRole('button', { name: '초대 코드 만들기' }).click();
  const code = (await page.getByTestId('invitation-code').textContent())!.trim();
  const added = await openOperator(browser, 'usb');
  await register(added, code, who.password, { confirmTotp: false });
  await expect(
    added.page.getByRole('heading', { name: `${who.name}님, 안녕하세요` }),
  ).toBeVisible();
  await requestRole(owner, 'ROLE_GRANT', role, who);
  const grant = (await choosePendingRequest(page, '역할 부여', roleLabel)).getByRole('form', {
    name: /결정$/u,
  });
  await grant.getByLabel('자기 승인 사유(필수)', { exact: true }).fill('담당을 둠');
  await grant.getByRole('button', { name: '승인' }).click();
  await expect(page.getByRole('status').filter({ hasText: '요청을 승인했습니다.' })).toBeVisible();
  return added;
}

test('the case handling operator finds a member, sees the code mails and ends every session', async ({
  browser,
}) => {
  caseOperator = await addOperator(
    browser,
    CASE_OPERATOR,
    'SUPPORT_OPERATOR',
    '사건 처리(support-operator)',
  );
  const { page } = caseOperator;
  const member = await createMember('푸른고래');
  await page.goto('/');
  // The home of the role that reads members has the sign-up steps.
  await expect(page.getByRole('region', { name: '가입 흐름' })).toBeVisible();
  await accessible(page);

  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '회원 찾기', exact: true })
    .click();
  const lookup = page.getByRole('form', { name: '회원 찾기' });
  await lookup.getByLabel('찾을 값', { exact: true }).selectOption({ label: '닉네임' });
  await lookup.getByRole('textbox').fill(member.nickname);
  await lookup.getByLabel('열람 목적', { exact: true }).selectOption({ label: '문의 처리' });
  await lookup.getByRole('button', { name: '찾기' }).click();
  await expect(page.getByRole('region', { name: member.nickname })).toContainText(member.email);
  // An address longer than a phone's line stays inside the page.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.setViewportSize(size);
  // The found member shows on the same page and in no address, so the lookup is the one view.
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe('/users');
  await page.getByRole('tab', { name: '코드 메일' }).click();
  await page.getByRole('tab', { name: '변경 이력' }).click();
  await accessible(page);
  expect(await recordedMemberViews(member)).toBe(1);

  expect(await openSessions(member)).toBe(1);
  await page.getByRole('button', { name: '모든 접속 끝내기' }).click();
  const confirm = page.getByRole('alertdialog', { name: '모든 접속 끝내기' });
  await confirm.getByLabel('사유', { exact: true }).selectOption({ label: '회원 요청' });
  await confirm.getByRole('button', { name: '모든 접속 끝내기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '접속 1개를 끝냈습니다.' }),
  ).toBeFocused();
  expect(await openSessions(member)).toBe(0);
  expect(await recordedMemberViews(member)).toBe(1);

  await lookup
    .getByLabel('찾을 값', { exact: true })
    .selectOption({ label: '코드 메일 받은 주소' });
  await lookup.getByRole('textbox').fill(member.email);
  await lookup.getByRole('button', { name: '찾기' }).click();
  await expect(page.getByText('코드 메일 기록을 찾았습니다.')).toBeAttached();
  await accessible(page);

  // The counts and the list of the events, with the longest period.
  await page.goto('/users/auth-events?days=90');
  await expect(page.getByRole('heading', { name: '로그인 실패' })).toBeVisible();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await accessible(page);
  // Another kind changes the list and leaves the charts on the page.
  await page.getByLabel('종류(목록만)', { exact: true }).selectOption({ label: '가입' });
  await expect(page).toHaveURL(/days=90&type=ACCOUNT_SIGNUP_SUCCEEDED$/u);
  await expect(page.getByText('이 조건의 사건이 없습니다.')).toBeVisible();
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
});

test('a word the case handling operator adds brings a nickname into review, which closes from the member', async () => {
  const { page } = caseOperator!;
  const member = await createMember('노란예시말고래');
  await page.goto('/moderation/terms');
  await page.getByRole('button', { name: '금칙어 추가' }).click();
  const add = page.getByRole('dialog', { name: '금칙어 추가' });
  await add.getByLabel('말', { exact: true }).fill('예시말');
  await add.getByLabel('사유', { exact: true }).selectOption({ label: '신고·검토에서 찾음' });
  // The first write of the session asks for the passkey again before the word is saved.
  const reauthenticated = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/reauthentication',
  );
  await add.getByRole('button', { name: '추가', exact: true }).click();
  expect((await reauthenticated).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: '새로 걸린 닉네임 1개' })).toBeFocused();
  await accessible(page);

  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '닉네임 검토', exact: true })
    .click();
  const reviews = page.getByRole('region', { name: '닉네임 검토 목록' });
  await expect(reviews.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('main')).not.toContainText(member.nickname);
  await accessible(page);
  await reviews.getByRole('link', { name: /열기$/u }).click();
  const review = page.getByRole('region', { name: '닉네임 검토' });
  await expect(review).toContainText(member.nickname);
  await review.getByRole('button', { name: '문제 없음으로 닫기' }).click();
  await expect(review.getByText('문제 없음으로 닫았습니다.')).toBeVisible();
  expect(await recordedMemberViews(member)).toBe(1);

  // The browser's back brings the list from before the close; it reads itself again.
  await page.goBack();
  await expect(page.getByText('검토할 닉네임이 없습니다.')).toBeVisible();
  await page.getByRole('button', { name: '다시 검사' }).click();
  await expect(page.getByRole('status').filter({ hasText: '다시 검사했습니다.' })).toBeVisible();
  await expect(page.getByText('검토할 닉네임이 없습니다.')).toBeVisible();

  await page.goto('/moderation/terms?source=OPERATIONS');
  await page.getByRole('button', { name: '예시말 고치기' }).click();
  const change = page.getByRole('dialog', { name: '금칙어 고치기' });
  await change.getByLabel('사용', { exact: true }).selectOption({ label: '사용 안 함' });
  await change.getByLabel('사유', { exact: true }).selectOption({ label: '잘못 막음' });
  await change.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('status').filter({ hasText: '저장했습니다.' })).toBeFocused();
  await expect(
    page.getByRole('row').filter({ hasText: '예시말' }).getByText('사용 안 함', { exact: true }),
  ).toBeVisible();
});

test('the case handling operator opens one college change of a member, once', async () => {
  const { page } = caseOperator!;
  const member = await createMember('초록고래');
  await useUpCollegeChange(member);
  await page.goto('/users');
  const lookup = page.getByRole('form', { name: '회원 찾기' });
  const find = async () => {
    await lookup.getByLabel('찾을 값', { exact: true }).selectOption({ label: '닉네임' });
    await lookup.getByRole('textbox').fill(member.nickname);
    await lookup.getByLabel('열람 목적', { exact: true }).selectOption({ label: '문의 처리' });
    await lookup.getByRole('button', { name: '찾기' }).click();
    await expect(page.getByRole('region', { name: member.nickname })).toBeVisible();
  };
  await find();
  await page.getByRole('button', { name: '정보 변경 기회 열기' }).click();
  const grant = page.getByRole('alertdialog', { name: '정보 변경 기회 열기' });
  await grant.getByLabel('무엇을 고치게 할지', { exact: true }).selectOption({ label: '단과대' });
  await grant.getByLabel('사유', { exact: true }).selectOption({ label: '회원 요청' });
  await accessible(page);
  await grant.getByRole('button', { name: '기회 열기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '단과대를 한 번 고칠 기회를 열었습니다.' }),
  ).toBeFocused();
  expect(await collegeChangesLeft(member)).toBe(1);

  // The chance is still there, so another one is refused.
  await page.getByRole('button', { name: '정보 변경 기회 열기' }).click();
  await grant.getByLabel('무엇을 고치게 할지', { exact: true }).selectOption({ label: '단과대' });
  await grant.getByLabel('사유', { exact: true }).selectOption({ label: '회원 요청' });
  await grant.getByRole('button', { name: '기회 열기' }).click();
  await expect(grant.getByRole('alert')).toContainText('이미 연 기회가 있거나');
  expect(await collegeChangesLeft(member)).toBe(1);
  await grant.getByRole('button', { name: '닫기' }).click();
  expect(await recordedMemberViews(member)).toBe(1);

  await find();
  await page.getByRole('tab', { name: '변경 이력' }).click();
  await expect(page.getByRole('region', { name: '계정 변경 이력' })).toContainText(
    '운영자가 정보 변경 기회를 엶',
  );
});

test('the case handling operator gives a member a temporary nickname and puts the old one back', async () => {
  const { page } = caseOperator!;
  const member = await createMember('주황고래');
  await page.goto('/users');
  const lookup = page.getByRole('form', { name: '회원 찾기' });
  await lookup.getByLabel('찾을 값', { exact: true }).selectOption({ label: '닉네임' });
  await lookup.getByRole('textbox').fill(member.nickname);
  await lookup.getByLabel('열람 목적', { exact: true }).selectOption({ label: '문의 처리' });
  await lookup.getByRole('button', { name: '찾기' }).click();
  await expect(page.getByRole('region', { name: member.nickname })).toBeVisible();

  await page.getByRole('button', { name: '임시 닉네임으로 바꾸기' }).click();
  const enforce = page.getByRole('alertdialog', { name: '임시 닉네임으로 바꾸기' });
  await enforce.getByLabel('사유 분류', { exact: true }).selectOption({ label: '혐오·차별 표현' });
  await enforce.getByLabel('바꾸는 이유', { exact: true }).selectOption({ label: '신고 검토' });
  await accessible(page);
  await enforce.getByRole('button', { name: '닉네임 바꾸기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '닉네임을 바꿨습니다.' })).toBeFocused();
  await expect(page.getByRole('region', { name: /^회원\d{6}$/u })).toBeVisible();
  // A temporary nickname is not replaced again.
  await expect(page.getByRole('button', { name: '임시 닉네임으로 바꾸기' })).toHaveCount(0);

  await page.getByRole('tab', { name: '제재 이력' }).click();
  const measures = page.getByRole('region', { name: '조치 목록' });
  await measures.getByRole('button', { name: /되돌리기/u }).click();
  const restore = page.getByRole('alertdialog', { name: '닉네임 되돌리기' });
  await restore.getByLabel('이유(필수)').fill('e2e 확인');
  await restore.getByRole('button', { name: '닉네임 되돌리기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '되돌렸습니다.' })).toBeFocused();
  await accessible(page);
  // The member, the measures and those of the accounts the member had before were read once each.
  expect(await recordedMemberViews(member)).toBe(3);

  await page.reload();
  await lookup.getByLabel('찾을 값', { exact: true }).selectOption({ label: '닉네임' });
  await lookup.getByRole('textbox').fill(member.nickname);
  await lookup.getByLabel('열람 목적', { exact: true }).selectOption({ label: '문의 처리' });
  await lookup.getByRole('button', { name: '찾기' }).click();
  await expect(page.getByRole('region', { name: member.nickname })).toBeVisible();
});

test('the case handling operator reviews a report and decides it once, with one recorded view', async () => {
  const { page } = caseOperator!;
  report = await createProfileReport(
    { reporter: '분홍고래', reported: '회색고래' },
    { detail: 'e2e 신고 설명', intro: 'e2e로 지어낸 소개' },
  );
  await page.goto('/');
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '신고', exact: true })
    .click();
  const reports = page.getByRole('region', { name: '신고 목록' });
  await expect(reports.getByRole('row')).toHaveCount(2);
  // The list tells neither what was written nor about whom, so it is no view.
  for (const hidden of [report.detail, report.intro, report.reported.nickname]) {
    await expect(page.getByRole('main')).not.toContainText(hidden);
  }
  await accessible(page);
  expect(await recordedReportViews(report)).toBe(0);

  await reports.getByRole('link').click();
  await expect(page.getByRole('region', { name: '프로필 신고' })).toContainText(report.detail);
  await expect(page.getByRole('region', { name: '신고된 글' })).toContainText(report.intro);
  await accessible(page);
  await page.getByRole('button', { name: '검토 시작' }).click();
  await expect(page.getByRole('status').filter({ hasText: '검토를 시작했습니다.' })).toBeFocused();

  const decision = page.getByRole('form', { name: '신고 결정' });
  await decision.getByLabel('결과').selectOption({ label: '위반을 확인하고 조치' });
  await decision.getByLabel('위반 정도').selectOption({ label: '중대' });
  await decision.getByLabel('조치', { exact: true }).selectOption({ label: '이용 정지' });
  const decide = decision.getByRole('button', { name: '결정하기' });
  await expect(decide).toBeDisabled();
  await decision.getByLabel('제안과 다르게 정한 이유(필수)').fill('e2e 확인');
  await decision.getByRole('checkbox', { name: /^신고된 글도 가리기/u }).check();
  await accessible(page);
  await decide.click();
  const confirm = page.getByRole('alertdialog', { name: '이용 정지 확인' });
  await accessible(page);
  await confirm.getByRole('button', { name: '이용 정지하기' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '결정했습니다. 조치하고 두 회원에게 알렸습니다.' }),
  ).toBeFocused();
  await expect(decision).toHaveCount(0);
  expect(await accountStatus(report.reported)).toBe('SUSPENDED');
  expect(await introHidden(report)).toBe(true);
  expect(await notificationKinds(report.reporter)).toEqual(['REPORT_RESOLVED']);
  expect(await notificationKinds(report.reported)).toEqual([
    'ENFORCEMENT_APPLIED',
    'ENFORCEMENT_APPLIED',
  ]);
  expect(await recordedReportViews(report)).toBe(1);

  await page.goto('/reports');
  await expect(page.getByText('열린 신고가 없습니다.')).toBeVisible();
});

test('the case handling operator changes the measures of the member, asks for a withdrawal and takes them back', async () => {
  const { page } = caseOperator!;
  const { reported } = report!;
  await page.goto(`/reports/${report!.id}`);
  await page.getByRole('link', { name: '회원 열기' }).click();
  await expect(page.getByRole('region', { name: reported.nickname })).toBeVisible();
  expect(await recordedMemberViews(reported)).toBe(1);
  await page.getByRole('tab', { name: '제재 이력' }).click();
  const measures = page.getByRole('region', { name: '조치 목록' });
  await expect(measures.getByRole('row')).toHaveCount(3);
  // The member, the measures and those of the accounts the member had before.
  await expect.poll(() => recordedMemberViews(reported)).toBe(3);
  await accessible(page);
  const done = (text: string) => page.getByRole('status').filter({ hasText: text });

  await measures.getByRole('button', { name: /^이용 정지 바꾸기/u }).click();
  const change = page.getByRole('dialog', { name: '이용 정지 바꾸기' });
  await change.getByLabel('위반 정도').selectOption({ label: '심각' });
  await change.getByLabel('바꾸는 이유(필수)').fill('e2e 확인');
  await accessible(page);
  await change.getByRole('button', { name: '조치 바꾸기' }).click();
  await expect(done('조치를 바꿨습니다.')).toBeFocused();
  await expect(measures.getByRole('row')).toHaveCount(4);
  await expect(page.getByRole('main')).toContainText('끝을 정하지 않음, 운영자가 풀 때까지');

  // Only the school email of the account asks for its withdrawal, and one request waits at a time.
  await page.getByRole('button', { name: '탈퇴 실행하기' }).click();
  const withdrawal = page.getByRole('alertdialog', { name: '회원 탈퇴 실행' });
  await withdrawal.getByLabel('요청 메일을 보낸 주소').fill('someone-else@example.test');
  await withdrawal.getByLabel('이유(필수)').fill('e2e 확인');
  await withdrawal.getByRole('button', { name: '탈퇴 실행' }).click();
  await expect(withdrawal.getByRole('alert')).toContainText('실행하지 않았습니다.');
  await accessible(page);
  expect(await waitingWithdrawals(reported)).toBe(0);
  await withdrawal.getByLabel('요청 메일을 보낸 주소').fill(reported.email);
  await withdrawal.getByRole('button', { name: '탈퇴 실행' }).click();
  await expect(done('탈퇴를 요청했습니다.')).toBeFocused();
  await expect(page.getByRole('button', { name: /실행하기$/u })).toHaveCount(0);
  expect(await waitingWithdrawals(reported)).toBe(1);

  await measures.getByRole('button', { name: /^시즌 소개 가림 글 되돌리기/u }).click();
  const restore = page.getByRole('alertdialog', { name: '시즌 소개 되돌리기' });
  await restore.getByLabel('이유(필수)').fill('e2e 확인');
  await restore.getByRole('button', { name: '글 되돌리기' }).click();
  await expect(done('글을 되돌렸습니다.')).toBeFocused();
  expect(await introHidden(report!)).toBe(false);
  expect(await accountStatus(reported)).toBe('SUSPENDED');

  await measures.getByRole('button', { name: /^이용 정지 취소/u }).click();
  const revoke = page.getByRole('alertdialog', { name: '이용 정지 취소' });
  await revoke.getByLabel('이유(필수)').fill('e2e 확인');
  await accessible(page);
  await revoke.getByRole('button', { name: '조치 취소하기' }).click();
  await expect(done('회원이 다시 이용할 수 있습니다.')).toBeFocused();
  expect(await accountStatus(reported)).toBe('ACTIVE');

  await page.getByRole('button', { name: '신고 없이 조치하기' }).click();
  const direct = page.getByRole('dialog', { name: '신고 없이 조치하기' });
  await direct.getByLabel('사유 분류').selectOption({ label: '스팸·광고' });
  await direct.getByLabel('위반 정도').selectOption({ label: '경미' });
  await direct.getByLabel('근거(필수)').fill('e2e 확인');
  await direct.getByRole('button', { name: '조치하기' }).click();
  await expect(done('조치했습니다.')).toBeFocused();
  await expect(measures.getByRole('row')).toHaveCount(5);
  await accessible(page);
  expect(await notificationKinds(reported)).toEqual([
    'ENFORCEMENT_APPLIED',
    'ENFORCEMENT_APPLIED',
    'ENFORCEMENT_APPLIED',
    'ENFORCEMENT_LIFTED',
    'ENFORCEMENT_LIFTED',
    'ENFORCEMENT_APPLIED',
  ]);
  // Every action drew the API's answer: the member, the measures and the earlier accounts were read once each.
  expect(await recordedMemberViews(reported)).toBe(3);
});

test('the case handling operator writes down an appeal sent by mail and takes the measure back on it', async () => {
  const { page } = caseOperator!;
  const { reported } = report!;
  const before = await notificationKinds(reported);
  await page.goto(`/users/${reported.id}?purpose=SUPPORT_HANDLING`);
  await page.getByRole('tab', { name: '제재 이력' }).click();
  await page
    .getByRole('button', { name: /^메일 이의 적기: 경고/u })
    .first()
    .click();
  const mailed = page.getByRole('dialog', { name: '메일 이의 적기' });
  await mailed.getByLabel('메일을 보낸 주소').fill('someone-else@example.test');
  await mailed.getByLabel('제목').fill('e2e 이의 제목');
  await mailed.getByLabel('내용').fill('e2e 이의 내용');
  await mailed.getByRole('button', { name: '이의 접수하기' }).click();
  await expect(mailed.getByRole('alert')).toContainText('접수하지 못했습니다.');
  await accessible(page);
  await mailed.getByLabel('메일을 보낸 주소').fill(reported.email);
  await mailed.getByRole('button', { name: '이의 접수하기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '이의를 접수했습니다.' })).toBeFocused();
  const link = page.getByRole('link', { name: /^이의 보기 경고/u });
  const appeal = {
    id: (await link.getAttribute('href'))!.split('/').at(-1)!,
    memberId: reported.id,
  };
  await accessible(page);

  await page.goto('/');
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '이의', exact: true })
    .click();
  const appeals = page.getByRole('region', { name: '이의 목록' });
  await expect(appeals.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('main')).not.toContainText('e2e 이의 제목');
  await accessible(page);
  expect(await recordedViews(appeal)).toBe(0);

  await appeals.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'e2e 이의 제목' })).toBeVisible();
  const measure = page.getByRole('region', { name: '조치 목록' });
  await expect(measure.getByRole('row')).toHaveCount(2);
  await expect(measure).toContainText('스팸·광고');
  await accessible(page);
  const decision = page.getByRole('form', { name: '이의 결정' });
  await decision.getByLabel('결과').selectOption({ label: '철회(조치 취소)' });
  await decision.getByLabel('철회하는 이유(필수)').fill('e2e 확인');
  await decision.getByLabel('회원에게 보낼 답변(필수)').fill('다시 확인하고 조치를 취소했습니다.');
  await decision.getByRole('button', { name: '결정하기' }).click();
  const confirm = page.getByRole('alertdialog', { name: '철회로 결정하기' });
  await accessible(page);
  await confirm.getByRole('button', { name: '철회로 결정' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '철회로 결정하고 이의를 끝냈습니다.' }),
  ).toBeFocused();
  await expect(decision).toHaveCount(0);
  await expect(measure).toContainText('취소됨');
  await expect(page.getByRole('region', { name: '주고받은 글' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await accessible(page);
  // The result is the one notification: a lifted measure is not told on its own.
  expect(await notificationKinds(reported)).toEqual([
    ...before,
    'SUPPORT_TICKET_CREATED',
    'SUPPORT_APPEAL_RESOLVED',
  ]);
  expect(await recordedViews(appeal)).toBe(1);
  // What the refresh button asks for: one more view.
  const again = await page.evaluate(
    async (url) => (await fetch(url, { method: 'POST' })).status,
    `/api/appeals/${appeal.id}/read`,
  );
  expect(again).toBe(200);
  expect(await recordedViews(appeal)).toBe(2);

  await page.getByRole('link', { name: '열린 이의 보기' }).click();
  await expect(page.getByText('열린 이의가 없습니다.')).toBeVisible();
});

test('the case handling operator opens the member feedback from the menu', async () => {
  const { page } = caseOperator!;
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '회원 의견', exact: true })
    .click();
  await expect(page.getByText('받은 의견이 없습니다.')).toBeVisible();
  await accessible(page);
});

test('the owner reads what members wrote while withdrawing and deletes one note, which the case handling operator may not', async () => {
  const [named, kept] = ['이름이 적힌 글', '방 온도가 달라 힘들었어요'];
  await createWithdrawalNotes([named, kept]);
  const id = await withdrawalNoteId(named);

  const { page: casePage } = caseOperator!;
  await casePage.goto('/insights/feedback');
  await expect(casePage.getByRole('table')).toContainText('12건');
  await expect(casePage.getByRole('main')).not.toContainText(named);
  await expect(casePage.getByRole('main')).not.toContainText(kept);
  const refused = await casePage.evaluate(
    async (url) => (await fetch(url, { method: 'POST' })).status,
    `/api/member-feedback/notes/${id}/delete`,
  );
  expect(refused).toBe(403);

  const { page } = owner;
  await page.goto('/insights/feedback');
  const notes = page.getByRole('region', { name: "'그 밖의 이유'에 쓴 글 · 2026년 11월" });
  await expect(notes.getByRole('listitem')).toHaveCount(2);
  await accessible(page);
  await notes
    .getByRole('listitem')
    .filter({ hasText: named })
    .getByRole('button', { name: '지우기' })
    .click();
  const confirm = page.getByRole('alertdialog', { name: '글 지우기' });
  await expect(confirm).toContainText(named);
  expect(await recordedNoteDeletions()).toEqual([]);
  await confirm.getByRole('button', { name: '지우기', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '글을 지웠습니다.' })).toBeFocused();
  await expect(notes.getByRole('listitem')).toHaveCount(1);
  await expect(notes).toContainText(kept);
  await expect(notes).not.toContainText(named);
  expect(await recordedNoteDeletions()).toEqual([{ startsOn: '2026-11-01', endsOn: '2026-11-30' }]);
});

test("a member taken away by an ended session does not come back with the browser's back", async () => {
  const member = await createMember('보라고래');
  // The clock of this page passes the 15 minutes while the session itself lives on, as with another window in use.
  const page = await caseOperator!.context.newPage();
  await page.clock.install();
  await page.goto(`/users/${member.id}?purpose=SUPPORT_HANDLING`);
  const main = page.getByRole('main');
  await expect(main).toContainText(member.email);
  await page.clock.runFor(16 * 60 * 1000);
  const removed = main.getByText('접속이 끝나 회원 정보를 지웠습니다.');
  await expect(removed).toBeVisible();
  await expect(main).not.toContainText(member.email);

  await main.getByRole('link', { name: '회원 찾기' }).click();
  await expect(page.getByRole('form', { name: '회원 찾기' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: '회원', exact: true })).toBeVisible();
  await expect(removed).toBeVisible();
  await expect(main).not.toContainText(member.email);
  expect(await recordedMemberViews(member)).toBe(1);
  await page.close();
});

test("a member read before the login page does not come back with the browser's back", async () => {
  const member = await createMember('하늘고래');
  const { context } = caseOperator!;
  const cookies = await context.cookies();
  const page = await context.newPage();
  await page.goto(`/users/${member.id}?purpose=SUPPORT_HANDLING`);
  const main = page.getByRole('main');
  await expect(main).toContainText(member.email);
  // A logout in another window: this one learns it from the next page, which is the login.
  await context.clearCookies();
  await page
    .getByRole('navigation', { name: '백오피스 메뉴' })
    .getByRole('link', { name: '인증 사건', exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/u);
  await expect(page.getByRole('heading', { name: '백오피스 로그인' })).toBeVisible();
  await page.goBack();
  await expect(main.getByText('접속이 끝나 회원 정보를 지웠습니다.')).toBeVisible();
  await expect(main).not.toContainText(member.email);
  expect(await recordedMemberViews(member)).toBe(1);
  await page.close();
  await context.addCookies(cookies);
});

test('the content operator has neither the member pages nor their calls', async ({ browser }) => {
  contentOperator = await addOperator(
    browser,
    CONTENT_OPERATOR,
    'CONTENT_EDITOR',
    '콘텐츠 운영(content-editor)',
  );
  const { page } = contentOperator;
  const member = await createMember('하얀고래');
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: '백오피스 메뉴' });
  await expect(menu.getByRole('link', { name: '공지', exact: true })).toBeVisible();
  await expect(menu.getByText('사건 처리')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '가입 흐름' })).toHaveCount(0);
  for (const path of [
    '/users',
    '/users/auth-events',
    `/users/${member.id}?purpose=SUPPORT_HANDLING`,
    '/moderation/terms',
    '/moderation/nickname-reviews',
    '/reports',
    `/reports/${report!.id}`,
    '/insights/feedback',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      '이 화면을 볼 권한이 없습니다.',
    );
    await expect(page.getByRole('main')).not.toContainText(member.nickname);
  }
  const status = (path: string, body?: unknown) =>
    page.evaluate(
      async ([url, sent]) =>
        (
          await fetch(url!, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            ...(sent ? { body: sent } : {}),
          })
        ).status,
      [path, body === undefined ? undefined : JSON.stringify(body)] as const,
    );
  const id = member.id;
  const term = { category: 'BLOCKED_TEXT', matchMode: 'INCLUDES', surface: 'ALL' };
  const measure = {
    kind: 'WARNING',
    severity: 'MINOR',
    reason: 'SPAM_OR_AD',
    stepOverrideReason: null,
  };
  for (const [path, body] of [
    ['/api/users/lookup', { nickname: member.nickname, purpose: 'SUPPORT_HANDLING' }],
    ['/api/users/code-mail-lookup', { email: member.email, purpose: 'SUPPORT_HANDLING' }],
    [`/api/users/${id}/sessions/end`, { reason: 'MEMBER_REQUEST' }],
    [`/api/users/${id}/academic-grants`, { kind: 'COLLEGE', reason: 'MEMBER_REQUEST' }],
    [
      `/api/users/${id}/nickname/enforce`,
      { expectedNickname: member.nickname, reason: 'REPORT_REVIEW', category: 'OTHER' },
    ],
    ['/api/moderation/terms', { ...term, term: '다른예시', reason: 'POLICY_UPDATE' }],
    [
      `/api/moderation/terms/${id}`,
      {
        ...term,
        isActive: false,
        expectedUpdatedAt: '2026-12-01T00:00:00.000Z',
        reason: 'POLICY_UPDATE',
      },
    ],
    ['/api/moderation/nickname-reviews/recheck', undefined],
    [`/api/moderation/nickname-reviews/${id}/dismiss`, { expectedNickname: member.nickname }],
    [`/api/reports/${report!.id}/review-start`, undefined],
    [`/api/reports/${report!.id}/decision`, { resolution: 'DISMISSED' }],
    [`/api/users/${id}/sanctions`, { purpose: 'REPORT_REVIEW' }],
    [`/api/users/${id}/earlier-accounts`, { purpose: 'REPORT_REVIEW' }],
    ['/api/sanctions', { userId: id, basis: 'e2e', lastMeasureId: null, measure }],
    [`/api/sanctions/${id}/revoke`, { reason: 'e2e' }],
    [`/api/sanctions/${id}/replace`, { reason: 'e2e', measure }],
    [`/api/content-measures/${id}/restore`, { reason: 'e2e' }],
    [`/api/users/${id}/restricted-withdrawal`, { email: member.email, reason: 'e2e' }],
    [
      '/api/appeals',
      {
        userId: id,
        measure: { record: 'SANCTION', id },
        email: member.email,
        subject: 'e2e',
        body: 'e2e',
      },
    ],
  ] as const) {
    expect(await status(path, body), path).toBe(403);
  }
  expect(await openSessions(member)).toBe(1);
  expect(await recordedMemberViews(member)).toBe(0);
  expect(await recordedReportViews(report!)).toBe(2);
});

test('a second owner rejects a request and the owner cancels one', async () => {
  // The auditor becomes a second owner (still a self-approval: the owner is the only approver).
  await requestRole(owner, 'ROLE_GRANT', 'OWNER');
  const grant = (await choosePendingRequest(owner.page, '역할 부여', '소유자(owner)')).getByRole(
    'form',
    { name: /결정$/u },
  );
  await grant.getByLabel('자기 승인 사유(필수)', { exact: true }).fill('둘째 승인자를 둠');
  await grant.getByRole('button', { name: '승인' }).click();
  await expect(
    owner.page.getByRole('status').filter({ hasText: '요청을 승인했습니다.' }),
  ).toBeVisible();

  // With two approvers the other owner decides, and a rejection needs a reason.
  await requestRole(owner, 'ROLE_REVOKE', 'AUDITOR');
  await operator.page.goto('/access');
  const revokeDetail = await choosePendingRequest(operator.page, '역할 회수', '감사 열람(auditor)');
  const revoke = revokeDetail.getByRole('form', { name: /결정$/u });
  await revoke.getByLabel('결정 사유(거절할 때 필수)', { exact: true }).fill('감사 담당을 유지함');
  await revoke.getByRole('button', { name: '거절' }).click();
  await expect(
    operator.page.getByRole('status').filter({ hasText: '요청을 거절했습니다.' }),
  ).toBeVisible();
  // The decided request stays chosen: once the page reads it again, the decision's reason and the status.
  await expect(revoke).toHaveCount(0);
  await expect(revokeDetail).toContainText('감사 담당을 유지함');
  await expect(revokeDetail.getByText('거절', { exact: true })).toBeVisible();

  await requestRole(owner, 'ROLE_GRANT', 'LEGAL_EDITOR');
  await (
    await choosePendingRequest(owner.page, '역할 부여', '법적 문서 편집(legal-editor)')
  )
    .getByRole('button', { name: '요청 취소' })
    .click();
  await expect(
    owner.page.getByRole('status').filter({ hasText: '요청을 취소했습니다.' }),
  ).toBeVisible();
  // A legal publish request the other owner rejects with a reason (no reading mark is needed to reject).
  await newDraftFromCurrent(owner.page, '거절될 개정');
  await owner.page.getByRole('button', { name: '게시 승인 요청' }).click();
  await expect(
    owner.page.getByRole('status').filter({ hasText: '게시 승인을 요청했습니다.' }),
  ).toBeVisible();
  const legal = await newestLegalRequest(operator.page, '게시 요청');
  const legalDecision = legal.getByRole('form', { name: /결정$/u });
  await legalDecision
    .getByLabel('결정 사유(거절할 때 필수)', { exact: true })
    .fill('변경 요약이 부족함');
  await legalDecision.getByRole('button', { name: '거절' }).click();
  await expect(
    operator.page.getByRole('status').filter({ hasText: '요청을 거절했습니다.' }),
  ).toBeVisible();
  await expect(legal).toContainText('변경 요약이 부족함');
});

test('the owner revokes an invitation, deactivates an account and records the monthly review', async ({
  browser,
}) => {
  const { page } = owner;
  await page.goto('/accounts');
  let drawer = await openInvite(page);
  let invite = drawer.getByRole('form', { name: '운영자 초대' });
  await invite.getByLabel('이메일', { exact: true }).fill(LEAVER.email);
  await invite.getByLabel('이름', { exact: true }).fill(LEAVER.name);
  await drawer.getByRole('button', { name: '초대 코드 만들기' }).click();
  const leaverCode = (await page.getByTestId('invitation-code').textContent())!.trim();
  leaver = await openOperator(browser, 'usb');
  await register(leaver, leaverCode, LEAVER.password, { confirmTotp: false });
  await expect(
    leaver.page.getByRole('heading', { name: `${LEAVER.name}님, 안녕하세요` }),
  ).toBeVisible();

  await page.goto('/accounts');
  drawer = await openInvite(page);
  invite = drawer.getByRole('form', { name: '운영자 초대' });
  await invite.getByLabel('이메일', { exact: true }).fill('unused@backoffice.test');
  await invite.getByLabel('이름', { exact: true }).fill('쓰지 않을 초대');
  await drawer.getByRole('button', { name: '초대 코드 만들기' }).click();
  await expect(page.getByTestId('invitation-code')).toBeVisible();
  await page.goto('/accounts');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'unused@backoffice.test' })
    .getByRole('button', { name: '초대 취소' })
    .click();
  await expect(page.getByRole('status').filter({ hasText: '초대를 취소했습니다.' })).toBeVisible();

  // The leaver keeps a console page open while the account is deactivated (README §4, ended access).
  await leaver.page.goto('/security');
  await expect(leaver.page.getByRole('heading', { name: '내 보안 설정' })).toBeVisible();

  await page
    .getByRole('row')
    .filter({ hasText: LEAVER.name })
    .getByRole('button', { name: '비활성화' })
    .click();
  const confirm = page.getByRole('alertdialog', { name: '계정 비활성화' });
  const deactivate = confirm.getByRole('form', { name: '계정 비활성화' });
  await deactivate.getByLabel('비활성화 사유', { exact: true }).fill('퇴직');
  await confirm.getByRole('button', { name: '비활성화', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '계정을 비활성화했습니다.' }),
  ).toBeVisible();
  const leaverRow = page.getByRole('row').filter({ hasText: LEAVER.name });
  await expect(leaverRow.getByRole('cell', { name: '비활성', exact: true })).toBeVisible();
  await expect(leaverRow.getByRole('button', { name: '비활성화' })).toHaveCount(0);
  // The dialog's opener left with the refreshed row, so focus waits on the result instead of falling to the page.
  await expect(
    page.getByRole('status').filter({ hasText: '계정을 비활성화했습니다.' }),
  ).toBeFocused();

  // (a) A new page in the leaver's browser: the cookie is still there but the API no longer knows the session.
  const reopened = await leaver.context.newPage();
  const reopenedCspViolations = watchCspViolations(reopened);
  await reopened.goto('/');
  await expect(reopened).toHaveURL(/\/login\?ended=closed$/u);
  // Next.js keeps an empty route announcer with the alert role on every page, so the notice is picked by its text.
  await expect(reopened.getByRole('alert').filter({ hasText: CLOSED_SHELL_NOTICE })).toHaveText(
    CLOSED_LOGIN_NOTICE,
  );
  expect(reopenedCspViolations).toEqual([]);
  await reopened.close();

  // (b) The page left open: its next BFF call finds the session closed. That answer clears the cookie, so it comes
  // after (a), whose page would otherwise go to the plain /login of a browser without a cookie.
  await leaver.page
    .getByRole('form', { name: 'passkey 추가' })
    .getByRole('button', { name: 'passkey 추가' })
    .click();
  const closedNotice = leaver.page.getByRole('alert').filter({ hasText: CLOSED_SHELL_NOTICE });
  await expect(closedNotice).toBeVisible();
  await expect(closedNotice.getByRole('link', { name: '다시 로그인' })).toHaveAttribute(
    'href',
    '/login?ended=closed',
  );
  // The screen's own result keeps its words and place but is read after the shell's notice (README §4).
  await expect(
    leaver.page.getByRole('status').filter({ hasText: '다시 로그인하세요.' }),
  ).toBeVisible();
  await expect(
    leaver.page.getByRole('alert').filter({ hasText: '다시 로그인하세요.' }),
  ).toHaveCount(0);

  await page.goto('/audit');
  await page.getByRole('button', { name: '월 점검 기록' }).click();
  const reviewDrawer = page.getByRole('dialog', { name: '월 점검 기록' });
  const review = reviewDrawer.getByRole('form', { name: '월 점검 기록' });
  await review.getByLabel('점검 메모(선택)', { exact: true }).fill('11월 대조 이상 없음');
  await reviewDrawer.getByRole('button', { name: '점검 완료 기록' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '점검 완료를 기록했습니다.' }),
  ).toBeVisible();
});

test('the owner reissues TOTP and recovery codes and adds a passkey on another device', async () => {
  const { page } = owner;
  await page.goto('/security');
  await page.getByRole('button', { name: 'TOTP 새로 발급' }).click();
  ownerTotpSecret = (await page.getByTestId('totp-secret').textContent())!.trim();
  await expect(page.getByText('확인한 TOTP가 없습니다.')).toBeVisible();
  await page.getByLabel('인증 앱의 6자리 코드', { exact: true }).fill(totpCode(ownerTotpSecret));
  await page.getByRole('button', { name: 'TOTP 확인' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'TOTP를 확인했습니다.' })).toBeVisible();

  await page.getByRole('button', { name: /^복구 코드 새로 발급/u }).click();
  const codes = page.getByRole('list', { name: '복구 코드' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  ownerRecoveryCode = (await codes.first().textContent())!.trim();

  // Adding a passkey also needs a re-authentication in the last five minutes. This session's last one, from the steps
  // before this, still counts, so the new, empty device answers only the registration.
  owner.authenticator = await replaceVirtualAuthenticator(owner.authenticator, 'usb');
  await page
    .getByRole('form', { name: 'passkey 추가' })
    .getByRole('button', { name: 'passkey 추가' })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'passkey를 추가했습니다.' }),
  ).toBeVisible();
});

test('the owner logs in with TOTP and with a recovery code; a recovery session adds a passkey', async () => {
  const { page } = owner;
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '백오피스 로그인' })).toBeVisible();

  await loginWithPassword(owner, OWNER.email, OWNER.password);
  await page.getByRole('button', { name: 'TOTP 코드로 복구 로그인' }).click();
  await page.getByLabel('TOTP 코드(6자리)', { exact: true }).fill(nextTotpCode(ownerTotpSecret));
  await page.getByRole('button', { name: '복구 로그인' }).click();
  await expect(page.getByRole('heading', { name: '복구 로그인' })).toBeVisible();
  owner.authenticator = await replaceVirtualAuthenticator(owner.authenticator, 'internal');
  await page.getByRole('button', { name: '새 passkey 등록' }).click();
  await expect(page.getByText('새 passkey를 등록했습니다.')).toBeVisible();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '백오피스 로그인' })).toBeVisible();

  await loginWithPassword(owner, OWNER.email, OWNER.password);
  await page.getByRole('button', { name: '복구 코드로 복구 로그인' }).click();
  await page.getByLabel('복구 코드', { exact: true }).fill(ownerRecoveryCode);
  await page.getByRole('button', { name: '복구 로그인' }).click();
  await expect(page.getByRole('heading', { name: '복구 로그인' })).toBeVisible();
  await page.getByRole('button', { name: '로그아웃' }).click();

  // The passkey added in the recovery session logs in.
  await loginWithPassword(owner, OWNER.email, OWNER.password);
  await page.getByRole('button', { name: 'passkey로 로그인' }).click();
  await expect(page.getByRole('heading', { name: `${OWNER.name}님, 안녕하세요` })).toBeVisible();

  // (c) The audit list names both recovery logins by their second factor, from the LOGIN metadata the API writes.
  await page.goto('/audit');
  const events = page.getByRole('table', { name: '관리자 감사 기록, 최신순' });
  await expect(
    events.getByRole('row').filter({ hasText: '복구 로그인(TOTP)' }).first(),
  ).toBeVisible();
  await expect(
    events.getByRole('row').filter({ hasText: '복구 로그인(복구 코드)' }).first(),
  ).toBeVisible();
});

test('the owner changes the password and issues a reset code an operator uses to set a new one', async () => {
  const { page } = owner;
  const ownerPassword = 'owner changed password 2026';
  await page.goto('/security');
  const change = page.getByRole('form', { name: '비밀번호 변경' });
  await change.getByLabel('새 비밀번호', { exact: true }).fill(ownerPassword);
  await change.getByLabel('새 비밀번호 확인', { exact: true }).fill(ownerPassword);
  await change.getByRole('button', { name: '비밀번호 변경' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '비밀번호를 바꿨습니다.' }),
  ).toBeVisible();

  // This session stays; the next login takes the new password.
  await page.goto('/accounts');
  await page
    .getByRole('row')
    .filter({ hasText: OPERATOR.name })
    .getByRole('button', { name: /비밀번호 재설정 코드 발급/u })
    .click();
  const code = (await page.getByTestId('password-reset-code').textContent())!.trim();

  // The code opens no session: it ends the operator's open one and leaves the passkey login to do.
  const operatorPassword = 'operator reset password 2026';
  const resetPage = await operator.context.newPage();
  const resetCspViolations = watchCspViolations(resetPage);
  resetPage.on('response', recordReachedRoute);
  await resetPage.goto('/password-reset');
  await resetPage.getByLabel('재설정 코드', { exact: true }).fill(code);
  await resetPage.getByLabel('새 비밀번호', { exact: true }).fill(operatorPassword);
  await resetPage.getByLabel('새 비밀번호 확인', { exact: true }).fill(operatorPassword);
  await resetPage.getByRole('button', { name: '비밀번호 바꾸기' }).click();
  await expect(
    resetPage.getByRole('status').filter({ hasText: '비밀번호를 바꿨습니다.' }),
  ).toBeVisible();
  expect(resetCspViolations).toEqual([]);
  await resetPage.close();
  await operator.page.goto('/');
  await expect(operator.page).toHaveURL(/\/login\?ended=closed$/u);

  await loginWithPassword(operator, OPERATOR.email, operatorPassword);
  await operator.page.getByRole('button', { name: 'passkey로 로그인' }).click();
  await expect(
    operator.page.getByRole('heading', { name: `${OPERATOR.name}님, 안녕하세요` }),
  ).toBeVisible();

  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByRole('heading', { name: '백오피스 로그인' })).toBeVisible();
  await loginWithPassword(owner, OWNER.email, ownerPassword);
  await page.getByRole('button', { name: 'passkey로 로그인' }).click();
  await expect(page.getByRole('heading', { name: `${OWNER.name}님, 안녕하세요` })).toBeVisible();
});

test('the flow reached every BFF route through the real backoffice API', () => {
  expect([...reachedRoutes].sort()).toEqual(
    [
      '/api/access/requests',
      '/api/access/requests/:id/approve',
      '/api/access/requests/:id/cancel',
      '/api/access/requests/:id/reject',
      '/api/accounts/:id/deactivate',
      '/api/accounts/:id/password-reset',
      '/api/accounts/invitations',
      '/api/accounts/invitations/:id/revoke',
      '/api/appeals',
      '/api/appeals/:id/decision',
      '/api/appeals/:id/read',
      '/api/audit/reviews',
      '/api/auth/login/passkey',
      '/api/auth/login/password',
      '/api/auth/login/recovery-code',
      '/api/auth/login/totp',
      '/api/auth/logout',
      '/api/auth/passkeys',
      '/api/auth/passkeys/options',
      '/api/auth/password',
      '/api/auth/password-reset',
      '/api/auth/reauthentication',
      '/api/auth/reauthentication/options',
      '/api/auth/recovery-codes',
      '/api/auth/registration',
      '/api/auth/registration/options',
      '/api/auth/totp',
      '/api/auth/totp/confirm',
      '/api/content-measures/:id/restore',
      '/api/faq/articles',
      '/api/faq/articles/:id',
      '/api/faq/articles/:id/publication',
      '/api/faq/articles/:id/published',
      '/api/legal/drafts',
      '/api/legal/drafts/:id',
      '/api/legal/drafts/:id/discard',
      '/api/legal/drafts/:id/publish-requests',
      '/api/legal/requests/:id/approve',
      '/api/legal/requests/:id/cancel',
      '/api/legal/requests/:id/reject',
      '/api/legal/versions/:id/withdraw-requests',
      '/api/member-feedback/notes/:id/delete',
      '/api/moderation/nickname-reviews/:id/dismiss',
      '/api/moderation/nickname-reviews/recheck',
      '/api/moderation/terms',
      '/api/moderation/terms/:id',
      '/api/notices',
      '/api/notices/:id',
      '/api/notices/:id/cancel-schedule',
      '/api/notices/:id/discard',
      '/api/notices/:id/publish',
      '/api/notices/:id/published',
      '/api/notices/:id/withdraw',
      '/api/promotion-links',
      '/api/promotion-links/:id/end',
      '/api/reports/:id/decision',
      '/api/reports/:id/review-start',
      '/api/sanctions',
      '/api/sanctions/:id/replace',
      '/api/sanctions/:id/revoke',
      '/api/support/tickets/:id/latest',
      '/api/support/tickets/:id/read',
      '/api/support/tickets/:id/replies',
      '/api/support/tickets/:id/resolve',
      '/api/support/tickets/:id/state',
      '/api/retention/lookups/identities',
      '/api/retention/lookups/vault-objects',
      '/api/retention/requests',
      '/api/retention/requests/:id/approve',
      '/api/retention/requests/:id/cancel',
      '/api/retention/requests/:id/open',
      '/api/retention/requests/:id/reject',
      '/api/users/:id/academic-grants',
      '/api/users/:id/earlier-accounts',
      '/api/users/:id/nickname/enforce',
      '/api/users/:id/restricted-withdrawal',
      '/api/users/:id/sanctions',
      '/api/users/:id/sessions/end',
      '/api/users/code-mail-lookup',
      '/api/users/lookup',
    ].sort(),
  );
});

test('state-changing BFF routes refuse forged origins and missing fetch metadata', async ({
  playwright,
}) => {
  const api = await playwright.request.newContext({ baseURL: 'http://localhost:4300' });
  const cases: Record<string, string>[] = [
    { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' },
    { origin: 'http://localhost:4300' },
    {
      origin: 'http://localhost:4300',
      'sec-fetch-site': 'same-origin',
      host: 'attacker.example:4300',
    },
  ];
  for (const headers of cases) {
    const response = await api.post('/api/access/requests', { headers, data: {} });
    expect(response.status()).toBe(403);
    expect(await response.json()).toEqual({ error: { code: 'forbidden_origin' } });
  }
  // A page request another localhost port or site caused never renders (and never reads a session).
  for (const site of ['same-site', 'cross-site']) {
    const page = await api.get('/login', { headers: { 'sec-fetch-site': site } });
    expect(page.status()).toBe(403);
  }
  // A prefetch from that page (`<link rel="prefetch">`) is refused the same way.
  const prefetches: Record<string, string>[] = [
    { purpose: 'prefetch' },
    { 'next-router-prefetch': '1' },
  ];
  for (const prefetch of prefetches) {
    const page = await api.get('/', { headers: { 'sec-fetch-site': 'same-site', ...prefetch } });
    expect(page.status()).toBe(403);
  }
  expect((await api.get('/login', { headers: { 'sec-fetch-site': 'none' } })).status()).toBe(200);
  await api.dispose();
});
