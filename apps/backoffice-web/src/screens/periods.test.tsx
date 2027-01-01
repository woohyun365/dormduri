import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showSessionEnd, type SessionEnd } from '@/client/session-end';
import { profileReport } from '@/ui/__stories__/report-fixtures';
import {
  chatDisclosure,
  holdDetail,
  retainedChatObjects,
  retainedIdentities,
  RETENTION_NOW,
  reviewDueHold,
  waitingHoldRequest,
} from '@/ui/__stories__/retention-fixtures';
import { ticketOpen } from '@/ui/__stories__/support-fixtures';
import { codeMail, dailyQuiet, newMember } from '@/ui/__stories__/user-fixtures';
import { SessionEndNotice } from './console/SessionEndNotice';
import { LoginScreen } from './login/LoginScreen';
import { EMPTY_STEP, MeasureFields } from './measures/MeasureFields';
import { PasswordResetScreen } from './password-reset/PasswordResetScreen';
import { RegistrationScreen } from './registration/RegistrationScreen';
import { ReportDecisionForm } from './reports/ReportDecisionForm';
import { openFailureWords } from './retention/disclosure-request';
import { DisclosureResult, RemovedDisclosure } from './retention/DisclosureResult';
import { HoldDetail } from './retention/HoldDetail';
import { HoldRequestDetail } from './retention/HoldRequestDetail';
import { HoldRequestForm } from './retention/HoldRequestForm';
import { NOTHING_PICKED } from './retention/picked-targets';
import { RetentionLookupScreen } from './retention/RetentionLookupScreen';
import { TicketScreen } from './support/TicketScreen';
import { AuthEventCharts } from './users/AuthEventCharts';
import { CodeMailRecords } from './users/CodeMailRecords';
import { MemberDetail } from './users/MemberDetail';

// A screen that tells a period follows the constant the server uses. Every constant is another number here than in the
// product, and no two are the same, so words that keep the old number, or read another constant, fail.
// `written-periods.test.ts` keeps new ones from being written by hand.

vi.mock('@repo/shared/support', async (original) => ({
  ...(await original<object>()),
  SUPPORT_TICKET_AUTO_CLOSE_DAYS: 101,
}));
vi.mock('@repo/safety-util', async (original) => ({
  ...(await original<object>()),
  CONTENT_MEASURE_APPEAL_DAYS: 102,
  SANCTION_HISTORY_DAYS: 103 * 365,
}));
vi.mock('@repo/shared/backoffice', async (original) => ({
  ...(await original<object>()),
  MEMBER_AUTH_EVENT_DAYS: 104,
  CODE_MAIL_REQUEST_DAYS: 105,
  AUTH_EVENT_MAX_DAYS: 106,
  OPERATOR_SESSION_IDLE_MINUTES: 107,
  OPERATOR_SESSION_MAX_HOURS: 108,
  OPERATOR_INVITATION_MINUTES: 109,
  OPERATOR_PASSWORD_RESET_MINUTES: 110,
  RETENTION_HOLD_MAX_YEARS: 111,
  RETENTION_HOLD_REVIEW_YEARS: 112,
  RETENTION_HOLD_RETRY_MINUTES: 113,
  RETENTION_HOLD_OVERDUE_MINUTES: 114,
  RETENTION_DISCLOSURE_WINDOW_HOURS: 115,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  act(() => showSessionEnd(null));
});

const nothing = () => {};
const choose = (label: string, value: string) =>
  userEvent.selectOptions(screen.getByLabelText(label), value);

const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const answer = (body: unknown) =>
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
  );

/** Finds a withdrawn member, picks one retained record and asks to open it. */
async function requestDisclosure() {
  await userEvent.type(
    screen.getByLabelText('탈퇴 회원 이메일', { selector: 'input' }),
    'withdrawn-member@example.test',
  );
  answer(retainedIdentities);
  await press('찾기');
  await press(/^식별 정보 5b1e0c74의 보관 기록 보기$/u);
  answer(retainedChatObjects);
  await press('보관 기록 찾기');
  await userEvent.click(await screen.findByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
  await choose('사유', '신고 검토');
  await userEvent.type(screen.getByLabelText('근거 문서 번호'), '2026-수사협조-0147');
  answer({});
  await press('열람 요청 보내기');
  await screen.findByText(/요청을 보냈습니다/u);
}

const sessionEnd = (end: SessionEnd) => ({
  page: <SessionEndNotice idleRemainingMs={60_000} absoluteRemainingMs={60_000} />,
  act: async () => act(() => showSessionEnd(end)),
});

interface Told {
  readonly page: ReactElement;
  /** What the operator does before the words are there. */
  readonly act?: () => Promise<unknown>;
  readonly words: readonly string[];
}

const TOLD: Readonly<Record<string, Told>> = {
  'the login page after no activity': {
    page: <LoginScreen ended="idle" />,
    words: ['107분 동안 활동이 없어'],
  },
  'the login page after an ended session': {
    page: <LoginScreen ended="expired" />,
    words: ['107분 동안 활동이 없었거나 로그인한 지 108시간이'],
  },
  'the login page after an unconfirmed logout': {
    page: <LoginScreen ended="unconfirmed" />,
    words: ['107분 안에 접속이 끝납니다.'],
  },
  'the console after no activity': { ...sessionEnd('idle'), words: ['107분 동안 활동이 없어'] },
  'the console at the longest session': {
    ...sessionEnd('absolute'),
    words: ['로그인한 지 108시간이 지나'],
  },
  'the sign-up code of an operator': {
    page: <RegistrationScreen />,
    words: ['발급 뒤 109분 안에'],
  },
  'the password reset code': { page: <PasswordResetScreen />, words: ['발급 뒤 110분 안에'] },
  'an inquiry that waits for the member': {
    page: <TicketScreen detail={ticketOpen} canReply canDecideAppeal operatorName="문의 담당" />,
    words: ['101일 동안 글이 없으면'],
  },
  'an inquiry to answer as resolved': {
    page: <TicketScreen detail={ticketOpen} canReply canDecideAppeal operatorName="문의 담당" />,
    act: () => choose('보낸 뒤 상태', 'RESOLVED'),
    words: ['다시 쓰면 열립니다. 101일 동안'],
  },
  'the reported text a report hides': {
    page: (
      <ReportDecisionForm detail={profileReport} canOpenMember pending={false} onDecide={nothing} />
    ),
    act: () => choose('결과', 'ACTION_TAKEN'),
    words: ['102일 안에 되돌리지'],
  },
  'a measure other than the suggested one': {
    page: (
      <MeasureFields
        id="measure"
        draft={{ ...EMPTY_STEP, severity: 'MINOR', kind: 'SUSPENSION' }}
        suggested={{ MINOR: 'WARNING', MAJOR: 'WARNING', CRITICAL: 'WARNING' }}
        canRestrictContent
        disabled={false}
        onChange={nothing}
      />
    ),
    words: ['지난 103년의 기록으로'],
  },
  'a member without sign-in records': {
    page: (
      <MemberDetail
        detail={newMember}
        purpose="SUPPORT_HANDLING"
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />
    ),
    words: ['최근 106일 기록 없음', '최근 104일 동안 인증 사건이'],
  },
  'the code mails of an email': {
    page: <CodeMailRecords codeMail={{ ...codeMail, requests: { items: [], truncated: false } }} />,
    words: ['최근 105일의 요청', '최근 105일 동안 요청한 기록이'],
  },
  'the sign-in events by day': {
    page: <AuthEventCharts daily={dailyQuiet} />,
    words: ['최근 106일에 로그인·가입 기록이'],
  },
  'a hold with an end': {
    page: (
      <HoldRequestForm
        picked={NOTHING_PICKED}
        pending={false}
        onPending={nothing}
        onRequested={nothing}
      />
    ),
    act: () => choose('보존 사유', 'DISPUTE_RESPONSE'),
    words: ['오늘부터 111년 안에서', '112년을 넘으면 112년마다'],
  },
  'a hold without an end': {
    page: (
      <HoldRequestForm
        picked={NOTHING_PICKED}
        pending={false}
        onPending={nothing}
        onRequested={nothing}
      />
    ),
    act: () => choose('보존 사유', 'LEGAL_HOLD'),
    words: ['기한 없음(112년마다 다시 검토)'],
  },
  'a hold to go on with': {
    page: (
      <HoldDetail
        detail={holdDetail(reviewDueHold)}
        canHold
        pending={false}
        failure={null}
        failureRef={createRef()}
        renderedAt={RETENTION_NOW}
        headingRef={createRef()}
        onRequest={nothing}
      />
    ),
    act: () => userEvent.click(screen.getByRole('button', { name: '계속 보존 요청' })),
    words: ['승인한 날부터 112년 뒤로'],
  },
  'an approved hold not carried out yet': {
    page: (
      <HoldRequestDetail
        request={waitingHoldRequest}
        accounts={null}
        self={false}
        canApprove
        canHold={false}
        pending={false}
        failure={null}
        failureRef={createRef()}
        headingRef={createRef()}
        onApprove={nothing}
        onReject={nothing}
        onCancel={nothing}
      />
    ),
    words: ['113분마다 자동으로', '114분이 넘으면'],
  },
  'a request to open retained records': {
    page: <RetentionLookupScreen canExport />,
    act: requestDisclosure,
    words: ['승인되면 115시간 안에'],
  },
  'an approval to open that ran out': {
    page: <p>{openFailureWords('conflict', 'lapsed')}</p>,
    words: ['승인 뒤 115시간이 지나'],
  },
  'an opened result': {
    page: <DisclosureResult disclosure={chatDisclosure} openedBy="보존 담당" />,
    words: ['107분이 지나면 접속이 끝나'],
  },
  'a result removed after no activity': {
    page: <RemovedDisclosure end="idle" />,
    words: ['107분 동안 활동이 없어'],
  },
  'a result removed at the longest session': {
    page: <RemovedDisclosure end="absolute" />,
    words: ['로그인한 지 108시간이 지나'],
  },
};

describe('the periods a screen tells', () => {
  it.each(Object.entries(TOLD))(
    'follow the constant: %s',
    async (_, { page, act: first, words }) => {
      const { container } = render(page);
      await first?.();

      const shown = container.textContent.replace(/\s+/gu, ' ');
      for (const word of words) expect(shown).toContain(word);
    },
  );
});
