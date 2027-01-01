import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { within } from 'storybook/test';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { activeAuditor, activeOwner } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  collectingFeedback,
  firstFeedbackPeriod,
  memberFeedback,
  memberFeedbackNotes,
  noFeedback,
  noFeedbackNotes,
} from '../../../ui/__stories__/member-feedback-fixtures';
import { activeCaseOperator } from '../../../ui/__stories__/user-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { MemberFeedbackScreen } from '../MemberFeedbackScreen';

// 회원 의견 inside the console shell: counts of ended periods, and what members wrote in them for the owner only.

const DELETE_SECOND =
  `/api/member-feedback/notes/${memberFeedbackNotes.periods[0]!.notes[1]!.id}/delete` as const;

const meta = {
  title: 'Insights/Member feedback',
  component: MemberFeedbackScreen,
  decorators: [consoleFrame],
  args: { feedback: memberFeedback, notes: memberFeedbackNotes },
  parameters: {
    consoleSession: activeOwner,
    nextjs: { navigation: { pathname: '/insights/feedback' } },
  },
} satisfies Meta<typeof MemberFeedbackScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const askSecond: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getAllByRole('button', { name: '지우기' })[1]!);
  await canvas.findByRole('alertdialog');
};
const deleteSecond: Play = async (context) => {
  await askSecond(context);
  const { canvas, userEvent } = context;
  await userEvent.click(
    within(canvas.getByRole('alertdialog')).getByRole('button', { name: '지우기' }),
  );
};

export const Periods: Story = {};

/** An older period: a choice is there that the newer one counts in the small ones. */
export const OlderPeriod: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText('기간'), '2027년 1~2월');
    await canvas.findByRole('columnheader', { name: '2026년 12월' });
  },
};

/** The case handling role reads the counts and is told nothing of the notes. */
export const CountsOnly: Story = {
  args: { notes: null },
  parameters: { consoleSession: activeCaseOperator },
};

export const DeleteNote: Story = { play: askSecond };

export const DeleteRefused: Story = {
  beforeEach: () => answerBff({ [DELETE_SECOND]: bffFailure(500, 'internal_error') }),
  play: async (context) => {
    await deleteSecond(context);
    await context.canvas.findByRole('alert');
  },
};

/** The story keeps the list it was given; the page reads it again without the note. */
export const NoteDeleted: Story = {
  beforeEach: () => answerBff({ [DELETE_SECOND]: null }),
  play: async (context) => {
    await deleteSecond(context);
    await context.canvas.findByText('글을 지웠습니다.');
  },
};

export const FirstPeriod: Story = {
  args: { feedback: firstFeedbackPeriod, notes: noFeedbackNotes },
};
export const Collecting: Story = { args: { feedback: collectingFeedback, notes: noFeedbackNotes } };
export const NoAnswers: Story = { args: { feedback: noFeedback, notes: noFeedbackNotes } };

export const Forbidden: Story = {
  parameters: { consoleSession: activeAuditor },
  render: () => <ForbiddenPage title="회원 의견" />,
};

const narrow = { globals: { viewport: { value: 'mobile390' } } } as const;
export const NarrowPeriods: Story = { ...Periods, ...narrow };
export const NarrowDeleteNote: Story = { ...DeleteNote, ...narrow };
