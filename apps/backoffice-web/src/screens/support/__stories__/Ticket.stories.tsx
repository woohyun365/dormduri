import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { activeAppealOperator, measureAppealTicket } from '../../../ui/__stories__/appeal-fixtures';
import { answerBff, bffFailure, bffWaiting } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeSupportOperator,
  ticketAppeal,
  ticketClosed,
  ticketLong,
  ticketOpen,
  ticketPrivacy,
  ticketResolved,
  ticketWithdrawal,
} from '../../../ui/__stories__/support-fixtures';
import { TicketScreen } from '../TicketScreen';

// One inquiry inside the console shell: read, answered, resolved, closed, or refused because it moved since.

const repliesPath = `/api/support/tickets/${ticketOpen.ticket.id}/replies` as const;
const resolvePath = `/api/support/tickets/${ticketOpen.ticket.id}/resolve` as const;
const readPath = `/api/support/tickets/${ticketOpen.ticket.id}/read` as const;
const statePath = `/api/support/tickets/${ticketOpen.ticket.id}/state` as const;
const latestPath = `/api/support/tickets/${ticketOpen.ticket.id}/latest` as const;
const ANSWERED_AT = '2026-12-01T01:04:00.000Z';
const moved = (status: string) => ({
  ticketId: ticketOpen.ticket.id,
  status,
  closedAt: status === 'WAITING_USER' ? null : ANSWERED_AT,
  statusChangedAt: ANSWERED_AT,
});

const WROTE_AGAIN_AT = '2026-12-01T01:02:10.000Z';
/** The inquiry once the member wrote again. */
const wroteAgain: typeof ticketOpen = {
  ticket: { ...ticketOpen.ticket, status: 'WAITING_OPERATOR', statusChangedAt: WROTE_AGAIN_AT },
  messages: [
    ...ticketOpen.messages,
    {
      id: 'wrote-again',
      senderType: 'USER',
      operatorDisplayName: null,
      body: '방금 다시 여니 결과가 잠깐 보였다가 사라졌어요.',
      createdAt: WROTE_AGAIN_AT,
    },
  ],
};
const answerWroteAgain = () =>
  answerBff({
    [statePath]: { status: wroteAgain.ticket.status, statusChangedAt: WROTE_AGAIN_AT },
    [latestPath]: wroteAgain,
  });

const meta = {
  title: 'Support/Ticket',
  component: TicketScreen,
  decorators: [consoleFrame],
  args: { detail: ticketOpen, canReply: true, canDecideAppeal: true, operatorName: '문의 담당' },
  parameters: {
    nextjs: { navigation: { pathname: `/support/${ticketOpen.ticket.id}` } },
    consoleSession: activeSupportOperator,
  },
} satisfies Meta<typeof TicketScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const typeAnswer: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(
    canvas.getByRole('textbox', { name: '회원에게 보낼 답변' }),
    '결과 화면이 비는 문제를 고쳤습니다. 다시 열어 확인해 주세요.',
  );
};
const send: Play = async (context) => {
  await typeAnswer(context);
  await context.userEvent.click(context.canvas.getByRole('button', { name: '답변 보내기' }));
};

export const Open: Story = {};

/** An appeal with its kind and target, in its second round. */
export const Appeal: Story = { args: { detail: ticketAppeal } };

/** An appeal against a measure: a question to the member goes out here, the decision on its own screen. */
export const MeasureAppeal: Story = {
  args: { detail: measureAppealTicket },
  parameters: { consoleSession: activeAppealOperator },
};

/** A privacy request with its deadline. */
export const PrivacyRequest: Story = { args: { detail: ticketPrivacy } };

/** The withdrawal a restricted member asks for: run here by an operator who decides measures. */
export const Withdrawal: Story = { args: { detail: ticketWithdrawal, canRunWithdrawal: true } };

const runWithdrawal: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '탈퇴 실행하기' }));
  await userEvent.type(canvas.getByLabelText('이유(필수)'), '11월 19일에 받은 요청');
};
export const WithdrawalConfirm: Story = { ...Withdrawal, play: runWithdrawal };

const withdrawalPath =
  `/api/users/${ticketWithdrawal.ticket.requesterUserId}/restricted-withdrawal` as const;
export const WithdrawalRun: Story = {
  ...Withdrawal,
  beforeEach: () => answerBff({ [withdrawalPath]: { requestedAt: ANSWERED_AT, skipped: null } }),
  play: async (context) => {
    await runWithdrawal(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '탈퇴 실행' }));
    await context.canvas.findByText(/탈퇴를 요청했습니다/u);
  },
};

export const Resolved: Story = { args: { detail: ticketResolved } };

export const Closed: Story = { args: { detail: ticketClosed } };

/** Without the permission to answer, the inquiry is only read. */
export const ReadOnly: Story = { args: { canReply: false } };

/** A subject from before the limit became 50, a long text and operator name, without a space to break at. */
export const LongContent: Story = { args: { detail: ticketLong } };

/** The answer is drawn from the API's response; the inquiry is not read again. */
export const Answered: Story = {
  beforeEach: () => answerBff({ [repliesPath]: moved('WAITING_USER') }),
  play: async (context) => {
    await send(context);
    await context.canvas.findByText(/답변을 보냈습니다/u);
  },
};

/** The inquiry moved since it was read: nothing was sent and the written answer stays. */
export const MovedSince: Story = {
  beforeEach: () =>
    answerBff({ [repliesPath]: bffFailure(409, 'conflict'), [readPath]: wroteAgain }),
  play: async (context) => {
    await send(context);
    await context.canvas.findByText('방금 다시 여니 결과가 잠깐 보였다가 사라졌어요.');
  },
};

/** A tab that is seen again asks at once, so the story does not wait ten seconds. */
const check = () => document.dispatchEvent(new Event('visibilitychange'));

const arrive: Play = async (context) => {
  await typeAnswer(context);
  check();
  await context.canvas.findByRole('button', { name: '새 글 1건 보기' });
};

/** The member wrote again while the inquiry is open: it is drawn by itself, under the answer that is being written. */
export const NewMessage: Story = { beforeEach: answerWroteAgain, play: arrive };

/** Sending over a message the operator did not go to stops once and says so. */
export const NewMessageHeldBack: Story = {
  beforeEach: answerWroteAgain,
  play: async (context) => {
    await arrive(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '답변 보내기' }));
    await context.canvas.findByText(/새 내용이 있어 보내지 않았습니다/u);
  },
};

export const Refreshing: Story = {
  beforeEach: () => answerBff({ [readPath]: bffWaiting() }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '새로고침' }));
  },
};

/** The check cannot go on: the screen says that new messages may be missing. */
export const CheckFailing: Story = {
  beforeEach: () => answerBff({ [statePath]: bffFailure(403, 'permission_denied') }),
  play: async (context) => {
    await typeAnswer(context);
    check();
    await context.canvas.findAllByText(/새 글을 확인하지 못하고 있습니다/u);
  },
};

export const SendFailed: Story = {
  beforeEach: () => answerBff({ [repliesPath]: bffFailure(503, 'upstream_unavailable') }),
  play: async (context) => {
    await send(context);
    await context.canvas.findByText(/서버에 연결하지 못했습니다/u);
  },
};

const openClose: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '답변 없이 닫기' }));
  await canvas.findByRole('alertdialog', { name: '문의 닫기' });
};

export const CloseConfirm: Story = { play: openClose };

/** An answer that closes the inquiry asks first too. */
export const CloseWithAnswerConfirm: Story = {
  play: async (context) => {
    const { canvas, userEvent } = context;
    await typeAnswer(context);
    await userEvent.selectOptions(canvas.getByLabelText('보낸 뒤 상태'), '닫힘');
    await userEvent.click(canvas.getByRole('button', { name: '답변 보내기' }));
    await canvas.findByRole('alertdialog', { name: '문의 닫기' });
  },
};

export const ClosedNow: Story = {
  beforeEach: () => answerBff({ [resolvePath]: moved('CLOSED') }),
  play: async (context) => {
    await openClose(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '문의 닫기' }));
    await context.canvas.findByText('문의를 닫았습니다.');
  },
};

export const LeaveConfirm: Story = {
  play: async (context) => {
    await typeAnswer(context);
    await context.userEvent.click(context.canvas.getByRole('link', { name: '답할 문의 보기' }));
    await context.canvas.findByRole('alertdialog', { name: '보내지 않은 답변' });
  },
};

export const Narrow: Story = {
  args: { detail: ticketAppeal },
  globals: { viewport: { value: 'mobile390' } },
};

export const NarrowNewMessage: Story = {
  ...NewMessage,
  globals: { viewport: { value: 'mobile390' } },
};

export const NarrowCloseConfirm: Story = {
  globals: { viewport: { value: 'mobile390' } },
  play: openClose,
};
