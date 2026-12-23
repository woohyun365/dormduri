import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { showSessionEnd } from '../../../client/session-end';
import { expect, waitFor } from 'storybook/test';
import { answerBff, type BffAnswers } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { reviewDismissed } from '../../../ui/__stories__/moderation-fixtures';
import {
  activeCaseOperator,
  member,
  MEMBER_ID,
  REVIEW_ITEM_ID,
} from '../../../ui/__stories__/user-fixtures';
import { MemberPurposeScreen } from '../MemberPurposeScreen';
import { MemberScreen } from '../MemberScreen';

// One member by its address inside the console shell, as a nickname review opens it.

const DISMISS: keyof BffAnswers = `/api/moderation/nickname-reviews/${REVIEW_ITEM_ID}/dismiss`;

const meta = {
  title: 'Users/Member',
  component: MemberScreen,
  decorators: [consoleFrame],
  args: { detail: member, canEndSessions: true, reviewItemId: REVIEW_ITEM_ID },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: `/users/${MEMBER_ID}` } },
  },
} satisfies Meta<typeof MemberScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FromReview: Story = {};

export const ReviewDismissed: Story = {
  beforeEach: () => answerBff({ [DISMISS]: reviewDismissed }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '문제 없음으로 닫기' }));
    await canvas.findByText('문제 없음으로 닫았습니다.');
  },
};

export const WithoutReview: Story = { args: { reviewItemId: null } };

/** The address had no purpose: nothing is read yet. */
export const PurposeFirst: Story = { render: () => <MemberPurposeScreen userId={MEMBER_ID} /> };

/** The operator's own session ended before a purpose was chosen: no member opens. */
export const PurposeSessionEnded: Story = {
  ...PurposeFirst,
  beforeEach: () => () => showSessionEnd(null),
  play: async ({ canvas }) => {
    window.dispatchEvent(new Event('backoffice:session-closed'));
    await waitFor(() => expect(canvas.getByRole('button', { name: '회원 열기' })).toBeDisabled());
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
