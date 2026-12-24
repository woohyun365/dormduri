import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getRouter } from '@storybook/nextjs-vite/navigation.mock';
import { useEffect, useState, type ComponentProps } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import { SESSION_CLOSED_EVENT } from '../../../client/bff-client';
import { showSessionEnd } from '../../../client/session-end';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { OWNER_ID, activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeRetentionApprover,
  activeRetentionOfficer,
  approvedDisclosureRequest,
  cancelledDisclosureRequest,
  chatDisclosure,
  disclosureRequest,
  everyDisclosureRequest,
  everyKindDisclosure,
  expiredDisclosureRequest,
  identityDisclosure,
  identityDisclosureRequest,
  lapsedDisclosureRequest,
  openedDisclosureRequest,
  pendingDisclosureRequests,
  rejectedDisclosureRequest,
  RETENTION_NOW,
  retentionAccountList,
  selfApprovedDisclosureRequest,
} from '../../../ui/__stories__/retention-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import type { DisclosureRequest } from '../disclosure-request';
import { RetentionRequestsScreen } from '../RetentionRequestsScreen';

// 열람 요청 as a master-detail inside the console shell: the approver's decision, the requester's one opening, its result
// and what a failed opening says. The page of a story does not read the request again, so a story after an opening keeps
// the request it started from.

const operator = ({ session }: typeof activeRetentionOfficer) => ({
  id: session.account.id,
  displayName: session.account.displayName,
});

const meta = {
  title: 'Retention/Requests',
  component: RetentionRequestsScreen,
  decorators: [consoleFrame],
  args: {
    requests: pendingDisclosureRequests,
    selected: disclosureRequest,
    accounts: retentionAccountList.accounts,
    self: operator(activeRetentionApprover),
    canRequest: false,
    canApprove: true,
    status: 'PENDING',
    nextPage: null,
    renderedAt: RETENTION_NOW,
  },
  parameters: {
    consoleSession: activeRetentionApprover,
    nextjs: { navigation: { pathname: '/retention/requests' } },
  },
} satisfies Meta<typeof RetentionRequestsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

/** The officer's view of one request of theirs. */
function officer(selected: DisclosureRequest): Partial<Story> {
  return {
    args: {
      requests: [
        selected,
        ...everyDisclosureRequest.filter((other) => other.id !== selected.id).slice(0, 3),
      ],
      selected,
      accounts: null,
      self: operator(activeRetentionOfficer),
      canRequest: true,
      canApprove: false,
      status: null,
    },
    parameters: { consoleSession: activeRetentionOfficer },
  };
}

/** Another operator's request waiting for the owner. */
export const PendingForApprover: Story = {};

export const RejectWithoutReason: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '거절' }));
    await canvas.findByRole('alert');
  },
};

/** The one active approver's own request: no reject, and the words on what is recorded. */
export const SelfApproval: Story = {
  args: {
    selected: { ...identityDisclosureRequest, requestedByAccountId: OWNER_ID },
    canRequest: true,
  },
};

export const Approved: Story = {
  beforeEach: () =>
    answerBff({
      [`/api/retention/requests/${disclosureRequest.id}/approve`]: {
        request: approvedDisclosureRequest,
      },
    }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '승인' }));
    await canvas.findByText('요청을 승인했습니다.');
  },
};

/** The page read again: the request the API closed while it was being decided. */
function ExpiredOnceReadAgain(args: ComponentProps<typeof RetentionRequestsScreen>) {
  const [readAgain, setReadAgain] = useState(false);
  useEffect(() => {
    getRouter().replace.mockImplementation(() => setReadAgain(true));
  }, []);
  const expired = { ...disclosureRequest, status: 'EXPIRED', closedAt: RETENTION_NOW } as const;
  return (
    <RetentionRequestsScreen
      {...args}
      {...(readAgain
        ? {
            requests: pendingDisclosureRequests.filter(({ id }) => id !== expired.id),
            selected: expired,
          }
        : {})}
    />
  );
}

/** The decision time passed while the page was open: the refusal says so. */
export const DecisionTimePassed: Story = {
  render: (args) => <ExpiredOnceReadAgain {...args} />,
  beforeEach: () =>
    answerBff({
      [`/api/retention/requests/${disclosureRequest.id}/approve`]: bffFailure(409, 'conflict'),
    }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '승인' }));
    await canvas.findByText(/^결정 기한이 지나 만료된 요청입니다/u);
  },
};

export const EveryStage: Story = {
  args: {
    requests: everyDisclosureRequest,
    selected: openedDisclosureRequest,
    status: null,
  },
};

export const SelfApproved: Story = {
  args: {
    requests: [selfApprovedDisclosureRequest],
    selected: selfApprovedDisclosureRequest,
    status: 'APPROVED',
  },
};

export const PendingForRequester: Story = officer(disclosureRequest);
export const Ready: Story = officer(approvedDisclosureRequest);
export const Opened: Story = officer(openedDisclosureRequest);
export const Lapsed: Story = officer(lapsedDisclosureRequest);
export const Rejected: Story = officer(rejectedDisclosureRequest);
export const Cancelled: Story = officer(cancelledDisclosureRequest);
export const Expired: Story = officer(expiredDisclosureRequest);

const confirm: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '보존 정보 열기' }));
  await canvas.findByRole('alertdialog', { name: '보존 정보 열기' });
};

export const OpenConfirmation: Story = { ...Ready, play: confirm };

const open: Play = async (context) => {
  await confirm(context);
  await context.userEvent.click(context.canvas.getByRole('button', { name: '열기' }));
};

const shown: Play = async (context) => {
  await open(context);
  await context.canvas.findByRole('region', { name: /^열람 결과/u });
};

const identityReady: DisclosureRequest = {
  ...approvedDisclosureRequest,
  id: identityDisclosureRequest.id,
  content: identityDisclosureRequest.content,
  vaultObjectCounts: [],
};

const openPath = (request: DisclosureRequest) =>
  `/api/retention/requests/${request.id}/open` as const;

/** Several chat messages with one target that could not be opened, and the file the approval includes. */
export const ResultChat: Story = {
  ...Ready,
  beforeEach: () => answerBff({ [openPath(approvedDisclosureRequest)]: chatDisclosure }),
  play: shown,
};

export const ResultIdentity: Story = {
  ...officer(identityReady),
  beforeEach: () => answerBff({ [openPath(identityReady)]: identityDisclosure }),
  play: shown,
};

export const ResultOtherKinds: Story = {
  ...Ready,
  beforeEach: () => answerBff({ [openPath(approvedDisclosureRequest)]: everyKindDisclosure }),
  play: shown,
};

/** Another choice in the list would lose the result, so the screen asks. */
export const LeavingResult: Story = {
  ...ResultChat,
  play: async (context) => {
    await shown(context);
    await context.userEvent.click(context.canvas.getByRole('link', { name: '거절' }));
    await context.canvas.findByRole('alertdialog', { name: '열람 결과를 닫습니다' });
  },
};

/** The session ended while the result was up: the values are gone and the rest of the screen stays. */
export const RemovedAfterIdle: Story = {
  ...ResultChat,
  play: async (context) => {
    await shown(context);
    showSessionEnd('idle');
    await context.canvas.findByRole('region', { name: '열람 결과를 지웠습니다' });
  },
};

/** The shell listens from an effect, which may run after play starts: the end is sent until the screen says it. */
const endSession = (words: () => HTMLElement) =>
  waitFor(() => {
    window.dispatchEvent(new Event(SESSION_CLOSED_EVENT));
    expect(words()).toBeInTheDocument();
  });

const AFTER_END = /^접속이 끝나 지금은 열 수 없습니다/u;

/** The session ended before the opening: nothing opens until a new login. */
export const EndedBeforeOpening: Story = {
  ...Ready,
  play: ({ canvas }) => endSession(() => canvas.getByText(AFTER_END)),
};

export const EndedInConfirmation: Story = {
  ...Ready,
  play: async (context) => {
    await confirm(context);
    await endSession(() => within(context.canvas.getByRole('alertdialog')).getByText(AFTER_END));
  },
};

export const EndedBeforeOpeningNarrow: Story = {
  ...EndedBeforeOpening,
  globals: { viewport: { value: 'mobile390' } },
};

/** The opening failed before the approval was spent. */
export const OpenFailed: Story = {
  ...Ready,
  beforeEach: () =>
    answerBff({ [openPath(approvedDisclosureRequest)]: bffFailure(500, 'internal_error') }),
  play: async (context) => {
    await open(context);
    await context.canvas.findByText('열지 못했습니다. 승인은 그대로이니 잠시 뒤 다시 여세요.');
  },
};

export const FilteredEmpty: Story = {
  args: { requests: [], selected: null, status: 'EXPIRED' },
};

export const Empty: Story = {
  args: { requests: [], selected: null, status: null },
};

/** One pixel under the width where the list and the detail stand side by side. */
export const Below1024: Story = {
  ...ResultChat,
  parameters: {
    ...Ready.parameters,
    viewport: {
      options: {
        below1024: { name: '1023px', styles: { width: '1023px', height: '800px' }, type: 'tablet' },
      },
    },
  },
  globals: { viewport: { value: 'below1024' } },
};

export const Narrow: Story = { ...ResultChat, globals: { viewport: { value: 'mobile390' } } };

export const RemovedNarrow: Story = {
  ...RemovedAfterIdle,
  globals: { viewport: { value: 'mobile390' } },
};

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="열람 요청" />,
  parameters: { consoleSession: activeAuditor },
};
