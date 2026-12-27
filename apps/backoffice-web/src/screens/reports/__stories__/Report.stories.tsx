import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure, type BffAnswers } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeReportOperator,
  earlierMeasuresReport,
  messageReport,
  profileReport,
  RENDERED_AT,
  replacedMeasureReport,
  resolvedReport,
  withdrawnReport,
} from '../../../ui/__stories__/report-fixtures';
import { ReportScreen } from '../ReportScreen';

// One report inside the console shell: read, start the review, decide.

const path = (action: string) =>
  `/api/reports/${messageReport.report.id}/${action}` as keyof BffAnswers;
const resolved = {
  reportId: messageReport.report.id,
  status: 'RESOLVED',
  reviewStartedAt: RENDERED_AT,
  closedAt: RENDERED_AT,
  resolution: 'ACTION_TAKEN',
};

const meta = {
  title: 'Reports/Report',
  component: ReportScreen,
  decorators: [consoleFrame],
  args: {
    readId: 'story-read',
    detail: messageReport,
    canDecide: true,
    canOpenMember: true,
    renderedAt: RENDERED_AT,
  },
  parameters: {
    nextjs: { navigation: { pathname: `/reports/${messageReport.report.id}` } },
    consoleSession: activeReportOperator,
  },
} satisfies Meta<typeof ReportScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const act =
  (severity: string): Play =>
  async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText('결과'), 'ACTION_TAKEN');
    await userEvent.selectOptions(canvas.getByLabelText('위반 정도'), severity);
  };
const suspend: Play = async (context) => {
  await act('CRITICAL')(context);
  await context.userEvent.click(context.canvas.getByRole('button', { name: '결정하기' }));
  await context.canvas.findByRole('alertdialog', { name: '이용 정지 확인' });
};
const other: Play = async (context) => {
  await act('MINOR')(context);
  await context.userEvent.selectOptions(context.canvas.getByLabelText('조치'), 'WARNING');
  await context.canvas.findByLabelText('제안과 다르게 정한 이유(필수)');
};

export const Submitted: Story = {};
export const Profile: Story = { args: { detail: profileReport } };
export const SuggestedStep: Story = { args: { detail: profileReport }, play: act('MAJOR') };
export const OtherStep: Story = { play: other };
/** The suggested step counts measures of the member's earlier accounts too. */
export const EarlierMeasures: Story = {
  args: { detail: earlierMeasuresReport },
  play: act('MINOR'),
};
export const SuspensionConfirm: Story = { play: suspend };
export const Decided: Story = {
  beforeEach: () => answerBff({ [path('decision')]: resolved }),
  play: async (context) => {
    await suspend(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '이용 정지하기' }));
    await context.canvas.findByText(/결정했습니다/u);
  },
};
export const DecisionRefused: Story = {
  beforeEach: () => answerBff({ [path('decision')]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await suspend(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '이용 정지하기' }));
    await context.canvas.findByText(/결정하지 못했습니다/u);
  },
};
export const ReplacedMeasure: Story = { args: { detail: replacedMeasureReport } };
export const WithdrawnMember: Story = { args: { detail: withdrawnReport } };
export const WithdrawnMemberStep: Story = {
  args: { detail: withdrawnReport },
  play: act('CRITICAL'),
};
export const WithdrawnMemberConfirm: Story = { args: { detail: withdrawnReport }, play: suspend };
export const Resolved: Story = { args: { detail: resolvedReport } };
export const ReadOnly: Story = { args: { canDecide: false } };
export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
export const NarrowOtherStep: Story = { ...Narrow, play: other };
export const NarrowSuspensionConfirm: Story = { ...Narrow, play: suspend };
