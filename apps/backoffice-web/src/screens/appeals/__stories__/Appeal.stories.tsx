import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  activeAppealOperator,
  appealChanged,
  appealRevoked,
  APPEALS_DRAWN_AT,
  decidedAppeal,
  erasedMeasureAppeal,
  hiddenTextAppeal,
  nicknameAppeal,
  nicknameAppealRevoked,
  overdueAppeal,
  reportResultAppeal,
  revokedMeasureAppeal,
  suspensionAppeal,
} from '../../../ui/__stories__/appeal-fixtures';
import { answerBff, bffFailure, type BffAnswers } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { AppealScreen } from '../AppealScreen';

// One appeal inside the console shell: read, decided, or refused because it moved since.

const DECIDE = `/api/appeals/${suspensionAppeal.appeal.id}/decision` as keyof BffAnswers;

const meta = {
  title: 'Appeals/Appeal',
  component: AppealScreen,
  decorators: [consoleFrame],
  args: {
    readId: 'story-read',
    detail: suspensionAppeal,
    canOpenMember: true,
    canOpenInquiry: true,
    canOpenReport: true,
    operatorName: '문의 담당',
    renderedAt: APPEALS_DRAWN_AT,
  },
  parameters: {
    nextjs: { navigation: { pathname: `/appeals/${suspensionAppeal.appeal.id}` } },
    consoleSession: activeAppealOperator,
  },
} satisfies Meta<typeof AppealScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const answer: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(
    canvas.getByLabelText('회원에게 보낼 답변(필수)'),
    '대화 전체를 다시 확인했습니다. 결과는 아래와 같습니다.',
  );
};
const uphold: Play = async (context) => {
  await context.userEvent.selectOptions(context.canvas.getByLabelText('결과'), 'UPHELD');
  await answer(context);
};
const revoke: Play = async (context) => {
  const { canvas, userEvent } = context;
  await userEvent.selectOptions(canvas.getByLabelText('결과'), 'REVOKED');
  await userEvent.type(
    canvas.getByLabelText('철회하는 이유(필수)'),
    '대화 전체를 보니 장난으로 주고받은 말이었음',
  );
  await answer(context);
};
const change: Play = async (context) => {
  const { canvas, userEvent } = context;
  await userEvent.selectOptions(canvas.getByLabelText('결과'), 'CHANGED');
  await userEvent.selectOptions(canvas.getByLabelText('위반 정도'), 'MAJOR');
  await userEvent.type(canvas.getByLabelText('바꾸는 이유(필수)'), '정도를 낮춤');
  await answer(context);
};
const ask =
  (fill: Play, title: string): Play =>
  async (context) => {
    await fill(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '결정하기' }));
    await context.canvas.findByRole('alertdialog', { name: title });
  };
const send =
  (fill: Play, title: string, action: string, shown: RegExp): Play =>
  async (context) => {
    await ask(fill, title)(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: action }));
    await context.canvas.findByText(shown);
  };

export const Suspension: Story = {};

/** Past its deadline, after the member answered a question. */
export const Overdue: Story = { args: { detail: overdueAppeal } };

/** A hidden text is given back or stays hidden. */
export const HiddenText: Story = { args: { detail: hiddenTextAppeal } };

/** The nickname before comes back, unless the member chose another or someone else took it. */
export const NicknameKept: Story = {
  args: { detail: nicknameAppeal },
  beforeEach: () =>
    answerBff({
      [`/api/appeals/${nicknameAppeal.appeal.id}/decision`]:
        nicknameAppealRevoked('KEPT_ORIGINAL_TAKEN'),
    }),
  play: send(revoke, '철회로 결정하기', '철회로 결정', /다른 회원이 전 닉네임을 쓰고 있어/u),
};

/** An operator took the measure back before: the appeal ends with that. */
export const AlreadyRevoked: Story = { args: { detail: revokedMeasureAppeal } };

export const ErasedMeasure: Story = { args: { detail: erasedMeasureAppeal } };

/** Answered on the inquiry screen, not decided here. */
export const ReportResult: Story = { args: { detail: reportResultAppeal } };

export const Decided: Story = { args: { detail: decidedAppeal } };

export const UpholdConfirm: Story = { play: ask(uphold, '유지로 결정하기') };

export const RevokeConfirm: Story = { play: ask(revoke, '철회로 결정하기') };

export const ChangeForm: Story = { play: change };

export const RevokedNow: Story = {
  beforeEach: () => answerBff({ [DECIDE]: appealRevoked }),
  play: send(revoke, '철회로 결정하기', '철회로 결정', /철회로 결정하고 이의를 끝냈습니다/u),
};

export const ChangedNow: Story = {
  beforeEach: () => answerBff({ [DECIDE]: appealChanged }),
  play: send(change, '변경으로 결정하기', '변경으로 결정', /변경으로 결정하고 이의를 끝냈습니다/u),
};

/** The appeal or the measure moved since it was read: nothing was decided and the written answer stays. */
export const MovedSince: Story = {
  beforeEach: () => answerBff({ [DECIDE]: bffFailure(409, 'conflict') }),
  play: send(uphold, '유지로 결정하기', '유지로 결정', /이의를 다시 읽고 결정하세요/u),
};

export const DecisionFailed: Story = {
  beforeEach: () => answerBff({ [DECIDE]: bffFailure(503, 'upstream_unavailable') }),
  play: send(uphold, '유지로 결정하기', '유지로 결정', /백오피스 API에 닿지 못했습니다/u),
};

export const LeaveConfirm: Story = {
  play: async (context) => {
    await answer(context);
    await context.userEvent.click(context.canvas.getByRole('link', { name: '열린 이의 보기' }));
    await context.canvas.findByRole('alertdialog', { name: '보내지 않은 결정' });
  },
};

export const Narrow: Story = {
  args: { detail: overdueAppeal },
  globals: { viewport: { value: 'mobile390' } },
};

export const NarrowChangeForm: Story = {
  globals: { viewport: { value: 'mobile390' } },
  play: change,
};

export const NarrowRevokeConfirm: Story = {
  globals: { viewport: { value: 'mobile390' } },
  play: ask(revoke, '철회로 결정하기'),
};
