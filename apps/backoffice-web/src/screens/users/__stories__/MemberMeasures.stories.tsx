import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure, type BffAnswers } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeReportOperator,
  earlierAccount,
  earlierAccounts,
  memberMeasures,
  nicknameMeasures,
  nicknameRestored,
  noEarlierAccounts,
  noMeasures,
  openEnded,
  openEndedMeasures,
  RENAMED_ID,
  skippedWithdrawal,
  stoppedWithdrawal,
  suspensionReplaced,
  suspensionRevoked,
  warned,
  withdrawnMeasures,
} from '../../../ui/__stories__/report-fixtures';
import {
  member,
  MEMBER_ID,
  suspendedMember,
  withdrawnMember,
} from '../../../ui/__stories__/user-fixtures';
import { MemberScreen } from '../MemberScreen';

// The 제재 이력 tab of one member and what an operator does there.

const RECORD: keyof BffAnswers = `/api/users/${MEMBER_ID}/sanctions`;
const EARLIER: keyof BffAnswers = `/api/users/${MEMBER_ID}/earlier-accounts`;
const REVOKE: keyof BffAnswers = `/api/sanctions/${openEnded.id}/revoke`;
const REPLACE: keyof BffAnswers = `/api/sanctions/${openEnded.id}/replace`;
const WITHDRAW: keyof BffAnswers = `/api/users/${MEMBER_ID}/restricted-withdrawal`;
/** The record reads the member's earlier accounts too; most members have none. */
const answer = (answers: BffAnswers) => answerBff({ [EARLIER]: noEarlierAccounts, ...answers });
const openEndedMember = {
  ...suspendedMember,
  user: { ...suspendedMember.user, suspendedUntil: null },
};

const meta = {
  title: 'Users/Member measures',
  component: MemberScreen,
  decorators: [consoleFrame],
  args: {
    readId: 'story-read',
    detail: member,
    purpose: 'REPORT_REVIEW',
    canEndSessions: true,
    canGrantAcademicChange: true,
    canDecideSanctions: true,
    canDecideAppeals: true,
    canEnforceNickname: true,
    reviewItemId: null,
  },
  parameters: {
    consoleSession: activeReportOperator,
    nextjs: { navigation: { pathname: `/users/${MEMBER_ID}` } },
  },
} satisfies Meta<typeof MemberScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const openTab: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('tab', { name: '제재 이력' }));
  await canvas.findByRole('heading', { name: '제재 이력' });
};
const openEarlier: Play = async (context) => {
  await openTab(context);
  await context.canvas.findByRole('region', { name: '전 계정의 제재 이력' });
};
const press =
  (name: string | RegExp): Play =>
  async (context) => {
    await openTab(context);
    await context.userEvent.click(await context.canvas.findByRole('button', { name }));
  };
const fill = async (
  { canvas, userEvent }: Parameters<Play>[0],
  label: string,
  text: string,
): Promise<void> => userEvent.type(await canvas.findByLabelText(label), text);

const direct: Play = async (context) => {
  await press('신고 없이 조치하기')(context);
  const { canvas, userEvent } = context;
  await userEvent.selectOptions(canvas.getByLabelText('사유 분류'), 'SPAM_OR_AD');
  await userEvent.selectOptions(canvas.getByLabelText('위반 정도'), 'MINOR');
  await fill(context, '근거(필수)', '문의 답변 중 같은 광고 글을 여러 번 보낸 것을 확인함');
};
const revoke: Play = async (context) => {
  await press(/^이용 정지 취소, 2026-12/u)(context);
  await fill(context, '이유(필수)', '다른 회원의 글을 잘못 본 것으로 확인함');
};
const replace: Play = async (context) => {
  await press(/^이용 정지 바꾸기/u)(context);
  const { canvas, userEvent } = context;
  await userEvent.selectOptions(canvas.getByLabelText('위반 정도'), 'MAJOR');
  await userEvent.selectOptions(canvas.getByLabelText('조치'), 'SUSPENSION');
  await fill(context, '제안과 다르게 정한 이유(필수)', '협박이 있어 이용을 막아야 함');
  await fill(context, '바꾸는 이유(필수)', '대화 전체를 보고 정도를 낮춤');
};
const withdraw: Play = async (context) => {
  await press('탈퇴 실행하기')(context);
  await fill(context, '문의 id', '0b6f2f0e-7a51-4c1e-9d35-2f4f7f1f7c11');
  await fill(context, '이유(필수)', '12월 24일에 받은 탈퇴 요청');
};
const withdrawByEmail: Play = async (context) => {
  await press('탈퇴 실행하기')(context);
  const { canvas, userEvent } = context;
  await userEvent.selectOptions(canvas.getByLabelText('요청을 받은 곳'), 'email');
  await fill(context, '요청 메일을 보낸 주소', 'member-one@example.test');
  await fill(context, '이유(필수)', '12월 22일에 받은 탈퇴 요청');
};
const mailedAppeal: Play = async (context) => {
  await press(/^메일 이의 적기: 이용 정지/u)(context);
  await fill(context, '메일을 보낸 주소', 'member-one@example.test');
  await fill(context, '제목', '이용 정지를 다시 봐 주세요');
  await fill(context, '내용', '신고된 대화는 앞부분이 잘려 있습니다. 대화 전체를 봐 주세요.');
};
const click =
  (name: string) =>
  async ({ canvas, userEvent }: Parameters<Play>[0]) =>
    userEvent.click(canvas.getByRole('button', { name }));

const restricted = {
  args: { detail: openEndedMember },
  beforeEach: () => answer({ [RECORD]: openEndedMeasures }),
} satisfies Partial<Story>;

export const History: Story = {
  beforeEach: () => answer({ [RECORD]: memberMeasures }),
  play: openTab,
};
export const NoHistory: Story = {
  beforeEach: () => answer({ [RECORD]: noMeasures }),
  play: openTab,
};
/** Measures of an account the member had before, which the suggested step counts. */
export const EarlierAccount: Story = {
  beforeEach: () => answer({ [RECORD]: memberMeasures, [EARLIER]: earlierAccount }),
  play: openEarlier,
};
export const EarlierAccounts: Story = {
  beforeEach: () => answer({ [RECORD]: memberMeasures, [EARLIER]: earlierAccounts }),
  play: openEarlier,
};
export const EarlierAccountsUnread: Story = {
  beforeEach: () =>
    answer({ [RECORD]: memberMeasures, [EARLIER]: bffFailure(503, 'upstream_unavailable') }),
  play: openEarlier,
};
export const OpenEndedSuspension: Story = { ...restricted, play: openTab };
export const LoadFailed: Story = {
  beforeEach: () => answer({ [RECORD]: bffFailure(503, 'upstream_unavailable') }),
  play: openTab,
};
export const ReadOnly: Story = {
  ...restricted,
  args: { ...restricted.args, canDecideSanctions: false, canDecideAppeals: false },
  play: openTab,
};
export const DirectMeasure: Story = {
  beforeEach: () => answer({ [RECORD]: noMeasures }),
  play: direct,
};
export const DirectMeasureDone: Story = {
  beforeEach: () => answer({ [RECORD]: noMeasures, '/api/sanctions': warned }),
  play: async (context) => {
    await direct(context);
    await click('조치하기')(context);
    await context.canvas.findByText(/조치했습니다/u);
  },
};
export const DirectMeasureRefused: Story = {
  beforeEach: () => answer({ [RECORD]: noMeasures, '/api/sanctions': bffFailure(409, 'conflict') }),
  play: async (context) => {
    await direct(context);
    await click('조치하기')(context);
    await context.canvas.findByText(/조치하지 못했습니다/u);
  },
};
export const RevokeConfirm: Story = { ...restricted, play: revoke };
export const Revoked: Story = {
  ...restricted,
  beforeEach: () => answer({ [RECORD]: openEndedMeasures, [REVOKE]: suspensionRevoked }),
  play: async (context) => {
    await revoke(context);
    await click('조치 취소하기')(context);
    await context.canvas.findByText(/조치를 취소했습니다/u);
  },
};
export const Replace: Story = { ...restricted, play: replace };
export const Replaced: Story = {
  ...restricted,
  beforeEach: () => answer({ [RECORD]: openEndedMeasures, [REPLACE]: suspensionReplaced }),
  play: async (context) => {
    await replace(context);
    await click('조치 바꾸기')(context);
    await context.canvas.findByText(/조치를 바꿨습니다/u);
  },
};
export const ReplaceRefused: Story = {
  ...restricted,
  beforeEach: () => answer({ [RECORD]: openEndedMeasures, [REPLACE]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await replace(context);
    await click('조치 바꾸기')(context);
    await context.canvas.findByText(/바꾸지 못했습니다/u);
  },
};
export const RestoreConfirm: Story = {
  beforeEach: () => answer({ [RECORD]: memberMeasures }),
  play: press(/^시즌 소개 가림 글 되돌리기/u),
};
export const MailedAppeal: Story = { ...restricted, play: mailedAppeal };
export const MailedAppealRecorded: Story = {
  ...restricted,
  beforeEach: () =>
    answer({
      [RECORD]: openEndedMeasures,
      '/api/appeals': { ticketId: 'd4a7c103-0000-4000-8000-00000000f301' },
    }),
  play: async (context) => {
    await mailedAppeal(context);
    await click('이의 접수하기')(context);
    await context.canvas.findByText(/이의를 접수했습니다/u);
  },
};
export const MailedAppealRefused: Story = {
  ...restricted,
  beforeEach: () =>
    answer({ [RECORD]: openEndedMeasures, '/api/appeals': bffFailure(409, 'conflict') }),
  play: async (context) => {
    await mailedAppeal(context);
    await click('이의 접수하기')(context);
    await context.canvas.findByText(/접수하지 못했습니다/u);
  },
};
/** Without the sanction permission the appeal is all there is to do. */
export const AppealsOnly: Story = {
  ...restricted,
  args: { ...restricted.args, canDecideSanctions: false },
  play: openTab,
};
const nicknameRestore: Play = async (context) => {
  await press(/^닉네임 변경 되돌리기/u)(context);
  await fill(context, '이유(필수)', '이의 신청을 확인해 보니 다른 뜻으로 쓴 말이었음');
};
export const NicknameHistory: Story = {
  beforeEach: () => answer({ [RECORD]: nicknameMeasures }),
  play: openTab,
};
export const NicknameRestoreConfirm: Story = { ...NicknameHistory, play: nicknameRestore };
export const NicknameKept: Story = {
  beforeEach: () =>
    answer({
      [RECORD]: nicknameMeasures,
      [`/api/content-measures/${RENAMED_ID}/restore`]: nicknameRestored('KEPT_ORIGINAL_TAKEN'),
    }),
  play: async (context) => {
    await nicknameRestore(context);
    await click('닉네임 되돌리기')(context);
    await context.canvas.findByText(/다른 회원이 전 닉네임을 쓰고 있어/u);
  },
};
export const WithdrawalConfirm: Story = { ...restricted, play: withdraw };
export const WithdrawalByEmail: Story = { ...restricted, play: withdrawByEmail };
export const WithdrawalRequested: Story = {
  ...restricted,
  beforeEach: () =>
    answer({
      [RECORD]: openEndedMeasures,
      [WITHDRAW]: { requestedAt: '2026-12-23T03:00:00.000Z', skipped: null },
    }),
  play: async (context) => {
    await withdraw(context);
    await click('탈퇴 실행')(context);
    await context.canvas.findByText(/탈퇴를 요청했습니다/u);
  },
};
export const WithdrawalSkipped: Story = {
  ...restricted,
  beforeEach: () => answer({ [RECORD]: skippedWithdrawal }),
  play: openTab,
};
/** Only the season was left: the restriction ended before the withdrawal. */
export const WithdrawalStopped: Story = {
  beforeEach: () => answer({ [RECORD]: stoppedWithdrawal }),
  play: openTab,
};
export const WithdrawnMember: Story = {
  args: {
    detail: {
      ...withdrawnMember,
      user: {
        ...withdrawnMember.user,
        status: 'SUSPENDED',
        withdrawnAt: '2026-12-23T01:15:00.000Z',
      },
    },
  },
  beforeEach: () => answer({ [RECORD]: withdrawnMeasures }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '제재 이력 보기' }));
    await canvas.findByRole('region', { name: '제재 이력' });
  },
};
const narrow = { globals: { viewport: { value: 'mobile390' } } } as const;
export const NarrowHistory: Story = { ...OpenEndedSuspension, ...narrow };
export const NarrowEarlierAccounts: Story = { ...EarlierAccounts, ...narrow };
export const NarrowDirectMeasure: Story = { ...DirectMeasure, ...narrow };
export const NarrowRevokeConfirm: Story = { ...RevokeConfirm, ...narrow };
export const NarrowMailedAppeal: Story = { ...MailedAppeal, ...narrow };
export const NarrowWithdrawalConfirm: Story = { ...WithdrawalConfirm, ...narrow };
