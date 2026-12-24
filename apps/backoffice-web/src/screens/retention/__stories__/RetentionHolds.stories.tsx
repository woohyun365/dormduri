import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeRetentionApprover,
  activeRetentionOfficer,
  disputeHold,
  doneHoldRequest,
  goneHoldRequest,
  holdDetail,
  holdList,
  placeHoldRequest,
  releaseHoldRequest,
  RETENTION_NOW,
  retentionAccountList,
  reviewDueHold,
  waitingHoldRequest,
} from '../../../ui/__stories__/retention-fixtures';
import { RetentionHoldsScreen } from '../RetentionHoldsScreen';

// 보존 목록: the holds in force with the officer's requests about them, and the approver's decision.

const officer = {
  accounts: null,
  self: { id: activeRetentionOfficer.session.account.id },
  canHold: true,
  canApprove: false,
} as const;
const approver = {
  accounts: retentionAccountList.accounts,
  self: { id: activeRetentionApprover.session.account.id },
  canHold: false,
  canApprove: true,
} as const;

const meta = {
  title: 'Retention/Holds',
  component: RetentionHoldsScreen,
  decorators: [consoleFrame],
  args: {
    view: 'active',
    holds: holdList,
    requests: [],
    selected: holdDetail(reviewDueHold),
    attention: { reviewDue: 1, waiting: 0 },
    nextPage: null,
    renderedAt: RETENTION_NOW,
    ...officer,
  },
  parameters: {
    consoleSession: activeRetentionOfficer,
    nextjs: { navigation: { pathname: '/retention/holds' } },
  },
} satisfies Meta<typeof RetentionHoldsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Active: Story = {};

export const ContinueLegalHold: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '계속 보존 요청' }));
  },
};

export const ContinueUntil: Story = {
  ...ContinueLegalHold,
  args: { selected: holdDetail(disputeHold) },
};

export const Release: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '보존 풀기 요청' }));
  },
};

export const RequestWaitsForDecision: Story = {
  args: {
    selected: holdDetail({
      ...reviewDueHold,
      openRequest: { id: releaseHoldRequest.id, kind: 'RETENTION_HOLD_RELEASE', status: 'PENDING' },
    }),
  },
};

export const PendingForApprover: Story = {
  args: {
    view: 'pending',
    holds: [],
    requests: [placeHoldRequest, releaseHoldRequest],
    selected: placeHoldRequest,
    ...approver,
  },
  parameters: { consoleSession: activeRetentionApprover },
};

export const ReleaseForApprover: Story = {
  ...PendingForApprover,
  args: { ...PendingForApprover.args, selected: releaseHoldRequest },
};

export const WaitingForExecution: Story = {
  args: {
    view: 'waiting',
    holds: [],
    requests: [waitingHoldRequest],
    selected: waitingHoldRequest,
    attention: { reviewDue: 1, waiting: 1 },
  },
};

export const EveryRequest: Story = {
  args: {
    view: 'requests',
    holds: [],
    requests: [placeHoldRequest, waitingHoldRequest, doneHoldRequest, goneHoldRequest],
    selected: goneHoldRequest,
    attention: { reviewDue: 1, waiting: 1 },
  },
};

export const Empty: Story = {
  args: { holds: [], selected: null, attention: { reviewDue: 0, waiting: 0 } },
};

export const Narrow: Story = { ...Release, globals: { viewport: { value: 'mobile390' } } };
