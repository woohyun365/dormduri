import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { showSessionEnd } from '../../../client/session-end';
import { expect, waitFor } from 'storybook/test';
import { answerBff, bffFailure, type BffAnswers } from '../../../ui/__stories__/bff-stub';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { nicknameEnforced, reviewDismissed } from '../../../ui/__stories__/moderation-fixtures';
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
const GRANT: keyof BffAnswers = `/api/users/${MEMBER_ID}/academic-grants`;

const ENFORCE: keyof BffAnswers = `/api/users/${MEMBER_ID}/nickname/enforce`;

const meta = {
  title: 'Users/Member',
  component: MemberScreen,
  decorators: [consoleFrame],
  args: {
    readId: 'story-read',
    detail: member,
    canEndSessions: true,
    canGrantAcademicChange: true,
    canDecideSanctions: true,
    canDecideAppeals: true,
    canEnforceNickname: true,
    purpose: 'SUPPORT_HANDLING',
    reviewItemId: REVIEW_ITEM_ID,
  },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: `/users/${MEMBER_ID}` } },
  },
} satisfies Meta<typeof MemberScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const openGrant: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '학업 변경 기회 열기' }));
  await canvas.findByRole('alertdialog');
};

const grant: Play = async (context) => {
  const { canvas, userEvent } = context;
  await openGrant(context);
  await userEvent.selectOptions(canvas.getByLabelText('무엇을 고치게 할지'), 'COLLEGE');
  await userEvent.selectOptions(canvas.getByLabelText('사유'), 'MEMBER_REQUEST');
  await userEvent.click(canvas.getByRole('button', { name: '기회 열기' }));
};

const openEnforce: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '임시 닉네임으로 바꾸기' }));
  await canvas.findByRole('alertdialog');
};

const enforce: Play = async (context) => {
  const { canvas, userEvent } = context;
  await openEnforce(context);
  await userEvent.selectOptions(canvas.getByLabelText('사유 분류'), 'HATE_OR_DISCRIMINATION');
  await userEvent.selectOptions(canvas.getByLabelText('바꾸는 이유'), 'RESERVED_OR_BLOCKED_TERM');
  await userEvent.click(canvas.getByRole('button', { name: '닉네임 바꾸기' }));
};

export const FromReview: Story = {};

export const ReviewDismissed: Story = {
  beforeEach: () => answerBff({ [DISMISS]: reviewDismissed }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '문제 없음으로 닫기' }));
    await canvas.findByText('문제 없음으로 닫았습니다.');
  },
};

export const WithoutReview: Story = { args: { reviewItemId: null } };

export const AcademicGrantDialog: Story = { ...WithoutReview, play: openGrant };

export const AcademicChangeGranted: Story = {
  ...WithoutReview,
  beforeEach: () => answerBff({ [GRANT]: { kind: 'COLLEGE' } }),
  play: async (context) => {
    await grant(context);
    await context.canvas.findByText(/기회를 열었습니다/u);
  },
};

/** Open already, not needed, or withdrawn meanwhile. */
export const AcademicGrantRefused: Story = {
  ...WithoutReview,
  beforeEach: () => answerBff({ [GRANT]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await grant(context);
    await context.canvas.findByRole('alert');
  },
};

export const NicknameEnforceDialog: Story = { ...WithoutReview, play: openEnforce };

export const NicknameEnforced: Story = {
  beforeEach: () => answerBff({ [ENFORCE]: nicknameEnforced }),
  play: async (context) => {
    await enforce(context);
    await context.canvas.findByText(/새 닉네임은 회원038214입니다/u);
  },
};

/** Changed meanwhile, temporary already, or withdrawn. */
export const NicknameEnforceRefused: Story = {
  ...WithoutReview,
  beforeEach: () => answerBff({ [ENFORCE]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await enforce(context);
    await context.canvas.findByRole('alert');
  },
};

/** The address had no purpose: nothing is read yet. */
export const PurposeFirst: Story = { render: () => <MemberPurposeScreen userId={MEMBER_ID} /> };

/** The operator's own session ended before a purpose was chosen: no member opens. */
export const PurposeSessionEnded: Story = {
  ...PurposeFirst,
  beforeEach: () => () => showSessionEnd(null),
  play: async ({ canvas }) => {
    // The shell listens once it is drawn.
    await waitFor(() => {
      window.dispatchEvent(new Event('backoffice:session-closed'));
      expect(canvas.getByRole('button', { name: '회원 열기' })).toBeDisabled();
    });
  },
};

export const NarrowAcademicGrantDialog: Story = {
  ...AcademicGrantDialog,
  globals: { viewport: { value: 'mobile390' } },
};
export const NarrowNicknameEnforceDialog: Story = {
  ...NicknameEnforceDialog,
  globals: { viewport: { value: 'mobile390' } },
};
export const NarrowNicknameEnforced: Story = {
  ...NicknameEnforced,
  globals: { viewport: { value: 'mobile390' } },
};
export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
