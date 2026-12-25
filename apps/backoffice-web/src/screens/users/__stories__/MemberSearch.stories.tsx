import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { showSessionEnd } from '../../../client/session-end';
import {
  answerBff,
  bffFailure,
  bffWaiting,
  type BffAnswers,
} from '../../../ui/__stories__/bff-stub';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeCaseOperator,
  codeMail,
  longMember,
  member,
  MEMBER_EMAIL,
  MEMBER_ID,
  monitoringMember,
  newMember,
  suspendedMember,
  withdrawnMember,
} from '../../../ui/__stories__/user-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { MemberSearchScreen } from '../MemberSearchScreen';

// 회원 찾기 inside the console shell: the lookup and the member it finds on the same page.

const LOOKUP = '/api/users/lookup';
const CODE_MAIL = '/api/users/code-mail-lookup';
const END: keyof BffAnswers = `/api/users/${MEMBER_ID}/sessions/end`;

const meta = {
  title: 'Users/Search',
  component: MemberSearchScreen,
  decorators: [consoleFrame],
  args: {
    canEndSessions: true,
    canGrantAcademicChange: true,
    canDecideSanctions: true,
    canDecideAppeals: true,
    canEnforceNickname: true,
  },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: '/users' } },
  },
} satisfies Meta<typeof MemberSearchScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const NARROW = { viewport: { value: 'mobile390' } };

const lookUp: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByLabelText('학교 email', { selector: 'input' }), MEMBER_EMAIL);
  await userEvent.selectOptions(canvas.getByLabelText('열람 목적'), 'SUPPORT_HANDLING');
  await userEvent.click(canvas.getByRole('button', { name: '찾기' }));
};

const find: Play = async (context) => {
  await lookUp(context);
  await context.canvas.findByRole('tablist', { name: '회원 기록' });
};

const openTab =
  (name: string): Play =>
  async (context) => {
    await find(context);
    await context.userEvent.click(context.canvas.getByRole('tab', { name }));
  };

const openEndDialog: Play = async (context) => {
  await find(context);
  await context.userEvent.click(context.canvas.getByRole('button', { name: '모든 접속 끝내기' }));
  await context.canvas.findByRole('alertdialog');
};

const endSessions: Play = async (context) => {
  const { canvas, userEvent } = context;
  await openEndDialog(context);
  await userEvent.selectOptions(canvas.getByLabelText('사유'), 'TAKEOVER_SUSPECTED');
  const [, confirm] = canvas.getAllByRole('button', { name: '모든 접속 끝내기' });
  await userEvent.click(confirm ?? canvas.getByRole('button', { name: '모든 접속 끝내기' }));
};

export const BeforeLookup: Story = {};

export const Searching: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: bffWaiting() }),
  play: lookUp,
};

export const Found: Story = { beforeEach: () => answerBff({ [LOOKUP]: member }), play: find };

export const CodeMailTab: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: member }),
  play: openTab('코드 메일'),
};

export const ChangesTab: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: member }),
  play: openTab('변경 이력'),
};

/** Nothing on record: each tab says so in a sentence. */
export const NewMember: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: newMember }),
  play: openTab('변경 이력'),
};

export const Suspended: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: suspendedMember }),
  play: find,
};

export const MonitoringAccount: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: monitoringMember }),
  play: find,
};

export const Withdrawn: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: withdrawnMember }),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByText('탈퇴한 회원');
  },
};

/** The longest values and every row the response can carry. */
export const LongValues: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: longMember }),
  play: find,
};

export const NothingFound: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: bffFailure(404, 'not_found') }),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByText('찾은 회원이 없습니다.');
  },
};

export const LookupFailed: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: bffFailure(500, 'internal_error') }),
  play: async (context) => {
    await lookUp(context);
    await context.canvas.findByRole('alert');
  },
};

/** The code mails of an address that need not belong to a member. */
export const CodeMailAddress: Story = {
  beforeEach: () => answerBff({ [CODE_MAIL]: codeMail }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText('찾을 값'), 'code-mail');
    await userEvent.type(
      canvas.getByLabelText('코드 메일 받은 주소', { selector: 'input' }),
      'recovery-one@example.test',
    );
    await userEvent.selectOptions(canvas.getByLabelText('열람 목적'), 'SUPPORT_HANDLING');
    await userEvent.click(canvas.getByRole('button', { name: '찾기' }));
    await canvas.findByRole('region', { name: '코드 메일 요청 기록' });
  },
};

export const EndSessionsDialog: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: member }),
  play: openEndDialog,
};

export const SessionsEnded: Story = {
  beforeEach: () => answerBff({ [LOOKUP]: member, [END]: { endedSessionCount: 3 } }),
  play: async (context) => {
    await endSessions(context);
    await context.canvas.findByText(/접속 3개를 끝냈습니다/u);
  },
};

/** The operator's own session ended: the member and the typed value are gone and nothing new can be looked up. */
export const OwnSessionEnded: Story = {
  beforeEach: () => {
    const restore = answerBff({ [LOOKUP]: member });
    return () => {
      showSessionEnd(null);
      restore();
    };
  },
  play: async (context) => {
    await find(context);
    window.dispatchEvent(new Event('backoffice:session-closed'));
    await context.canvas.findByText(/찾은 결과를 지웠습니다/u);
  },
};

export const Narrow: Story = { ...Found, globals: NARROW };
export const NarrowBeforeLookup: Story = { globals: NARROW };
export const NarrowCodeMailTab: Story = { ...CodeMailTab, globals: NARROW };
export const NarrowEndSessionsDialog: Story = { ...EndSessionsDialog, globals: NARROW };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="회원 찾기" />,
  parameters: { consoleSession: activeAuditor },
};
