import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  activeOwner,
  activeOwnerWithoutRecovery,
  operationsOverviewExceeded,
  operationsOverviewQuiet,
  operationsReaderSession,
  ownerWithoutRecovery,
} from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { activeRetentionApprover } from '../../../ui/__stories__/retention-fixtures';
import { activeCaseOperator, signupFunnels } from '../../../ui/__stories__/user-fixtures';
import { HomeDashboard } from '../HomeDashboard';

// The home dashboard inside the console shell: what waits for the operator, from the session and the first pages of
// pending access and legal requests the home page read.

const meta = {
  title: 'Home/Dashboard',
  component: HomeDashboard,
  decorators: [consoleFrame],
  args: {
    session: activeOwner.session,
    pending: { count: 2, overflow: false },
    legalPending: { count: 1, overflow: false },
  },
  parameters: { nextjs: { navigation: { pathname: '/' } } },
} satisfies Meta<typeof HomeDashboard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Owner: Story = {};

/** No confirmed TOTP and no recovery codes: the warning with its link to 내 보안 설정. */
export const RecoveryMissing: Story = {
  args: { session: ownerWithoutRecovery },
  parameters: { consoleSession: activeOwnerWithoutRecovery },
};

/** The first page of pending requests has a next page. */
export const PendingOverflow: Story = { args: { pending: { count: 50, overflow: true } } };

/** No approve permission (nothing read) and the recovery means ready. */
export const NothingToDo: Story = { args: { pending: null, legalPending: null } };

/** The pending requests could not be read: the line says so and links to 권한 요청; the rest of the home stays. */
export const PendingUnread: Story = { args: { pending: 'unavailable' } };

/** The pending legal requests could not be read: their own line says so and links to 게시 요청. */
export const LegalPendingUnread: Story = { args: { legalPending: 'unavailable' } };

/** A session with `admin:operations:read`: 운영 현황 lists what is past its threshold, then the waiting counts. */
export const OperationsExceeded: Story = {
  args: { session: operationsReaderSession, operations: operationsOverviewExceeded },
};

/** The approver of requests to open retained data: their own line. */
export const RetentionPending: Story = {
  args: {
    session: activeRetentionApprover.session,
    retentionPending: { count: 1, overflow: false },
  },
  parameters: { consoleSession: activeRetentionApprover },
};

/** Waiting items all within their thresholds. */
export const OperationsQuiet: Story = {
  args: { session: operationsReaderSession, operations: operationsOverviewQuiet },
};

/** The operations summary could not be read: its card says so; the rest of the home stays. */
export const OperationsUnread: Story = {
  args: { session: operationsReaderSession, operations: 'unavailable' },
};

/** A session with `admin:user:read`: how many who signed up went on to each step. */
export const SignupSteps: Story = {
  args: { session: activeCaseOperator.session, pending: null, legalPending: null, signupFunnels },
  parameters: { consoleSession: activeCaseOperator },
};

export const NarrowSignupSteps: Story = {
  ...SignupSteps,
  globals: { viewport: { value: 'mobile390' } },
};

export const SignupStepsUnread: Story = {
  ...SignupSteps,
  args: { ...SignupSteps.args, signupFunnels: 'unavailable' },
};
