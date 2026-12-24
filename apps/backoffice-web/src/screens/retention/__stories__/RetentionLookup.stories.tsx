import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure, bffWaiting } from '../../../ui/__stories__/bff-stub';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeRetentionOfficer,
  disclosureRequest,
  retainedChatObjects,
  retainedIdentities,
  retainedSegmentObject,
} from '../../../ui/__stories__/retention-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { RetentionLookupScreen } from '../RetentionLookupScreen';

// 대상 찾기 inside the console shell: the lookup form, what it finds by step, and the request for the chosen targets.

const IDENTITIES = '/api/retention/lookups/identities';
const VAULT = '/api/retention/lookups/vault-objects';
const REQUESTS = '/api/retention/requests';

const meta = {
  title: 'Retention/Lookup',
  component: RetentionLookupScreen,
  decorators: [consoleFrame],
  args: { canExport: true },
  parameters: {
    consoleSession: activeRetentionOfficer,
    nextjs: { navigation: { pathname: '/retention' } },
  },
} satisfies Meta<typeof RetentionLookupScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const lookUp: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(
    canvas.getByLabelText('탈퇴 회원 email', { selector: 'input' }),
    'withdrawn-member@example.test',
  );
  await userEvent.click(canvas.getByRole('button', { name: '찾기' }));
};

const browse: Play = async (context) => {
  const { canvas, userEvent } = context;
  await lookUp(context);
  await userEvent.click(
    await canvas.findByRole('button', { name: '식별 정보 5b1e0c74의 보관 기록 보기' }),
  );
  await userEvent.click(canvas.getByRole('button', { name: '보관 기록 찾기' }));
  await canvas.findByRole('region', { name: '보관 기록 표' });
};

const pickMessages: Play = async (context) => {
  const { canvas, userEvent } = context;
  await browse(context);
  await userEvent.click(canvas.getByRole('checkbox', { name: '보관 기록 c1a0f3b6 고르기' }));
  await userEvent.click(canvas.getByRole('checkbox', { name: '보관 기록 c2b1a4c7 고르기' }));
};

const answers = { [IDENTITIES]: retainedIdentities, [VAULT]: retainedChatObjects } as const;

export const BeforeLookup: Story = {};

export const Searching: Story = {
  beforeEach: () => answerBff({ [IDENTITIES]: bffWaiting() }),
  play: lookUp,
};

export const IdentitiesFound: Story = {
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByRole('region', { name: '식별 정보 표' });
  },
};

export const NothingFound: Story = {
  beforeEach: () => answerBff({ [IDENTITIES]: { identities: [] } }),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByText('찾은 보존 정보가 없습니다.');
  },
};

export const LookupFailed: Story = {
  beforeEach: () => answerBff({ [IDENTITIES]: bffFailure(500, 'internal_error') }),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByRole('alert');
  },
};

export const VaultObjects: Story = { beforeEach: () => answerBff(answers), play: browse };

/** A kind that cannot be opened yet is found and cannot be chosen. */
export const SegmentFound: Story = {
  beforeEach: () => answerBff({ ...answers, [VAULT]: retainedSegmentObject }),
  play: browse,
};

export const IdentityRequest: Story = {
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    const { canvas, userEvent } = context;
    await lookUp(context);
    await userEvent.click(
      await canvas.findByRole('checkbox', { name: '식별 정보 5b1e0c74 고르기' }),
    );
    await userEvent.selectOptions(canvas.getByLabelText('사유'), 'REPORT_REVIEW');
  },
};

export const VaultRequestWithExport: Story = {
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    await pickMessages(context);
    await context.userEvent.selectOptions(
      context.canvas.getByLabelText('사유'),
      'LAW_ENFORCEMENT_REQUEST',
    );
  },
};

/** The same targets, to keep them past their deadline: a legal hold without an end. */
export const HoldRequest: Story = {
  args: { canHold: true },
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    const { canvas, userEvent } = context;
    await lookUp(context);
    await userEvent.click(
      await canvas.findByRole('checkbox', { name: '식별 정보 5b1e0c74 고르기' }),
    );
    await userEvent.click(canvas.getByRole('radio', { name: '보존 걸기' }));
    await userEvent.selectOptions(canvas.getByLabelText('보존 사유'), 'LEGAL_HOLD');
  },
};

export const HoldRequestUntil: Story = {
  args: { canHold: true },
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    const { canvas, userEvent } = context;
    await pickMessages(context);
    await userEvent.click(canvas.getByRole('radio', { name: '보존 걸기' }));
    await userEvent.selectOptions(canvas.getByLabelText('보존 사유'), 'DISPUTE_RESPONSE');
  },
};

/** One request names one kind of target. */
export const MixedTargets: Story = {
  beforeEach: () => answerBff(answers),
  play: async (context) => {
    await pickMessages(context);
    await context.userEvent.click(
      context.canvas.getByRole('checkbox', { name: '식별 정보 5b1e0c74 고르기' }),
    );
  },
};

export const Requested: Story = {
  beforeEach: () => answerBff({ ...answers, [REQUESTS]: { request: disclosureRequest } }),
  play: async (context) => {
    const { canvas, userEvent } = context;
    await pickMessages(context);
    await userEvent.selectOptions(canvas.getByLabelText('사유'), 'LAW_ENFORCEMENT_REQUEST');
    await userEvent.type(canvas.getByLabelText('근거 문서 번호'), '2026-수사협조-0147');
    await userEvent.click(canvas.getByRole('button', { name: '열람 요청 보내기' }));
    await canvas.findByText(/요청을 보냈습니다/u);
  },
};

export const Narrow: Story = {
  ...VaultRequestWithExport,
  globals: { viewport: { value: 'mobile390' } },
};

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="대상 찾기" />,
  parameters: { consoleSession: activeAuditor },
};
