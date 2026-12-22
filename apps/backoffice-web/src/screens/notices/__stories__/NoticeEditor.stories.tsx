import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeContentEditor,
  noticeDraft,
  noticeEnded,
  noticeLive,
  noticeLong,
  noticeMaintenanceDraft,
  noticeOverMaintenanceDraft,
  noticePassedDraft,
  noticeScheduled,
  NOTICES_DRAWN_AT,
  noticeWithdrawn,
} from '../../../ui/__stories__/notice-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { NoticeEditor } from '../NoticeEditor';

// One notice inside the console shell, in each stage: a draft is written, discarded or published, a scheduled or live
// one is changed, cancelled or withdrawn, and an ended or withdrawn one is read.

const meta = {
  title: 'Notices/Editor',
  component: NoticeEditor,
  decorators: [consoleFrame],
  args: {
    notice: noticeDraft,
    canEdit: true,
    canPublish: true,
    renderedAt: NOTICES_DRAWN_AT,
  },
  parameters: {
    nextjs: { navigation: { pathname: `/notices/${noticeDraft.id}` } },
    consoleSession: activeContentEditor,
  },
} satisfies Meta<typeof NoticeEditor>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

export const Draft: Story = {};

/** A maintenance notice with a planned start: its publication makes a schedule. */
export const MaintenanceDraft: Story = { args: { notice: noticeMaintenanceDraft } };

/** The planned start passed: the publication stays closed and says what to change. */
export const PassedStart: Story = { args: { notice: noticePassedDraft } };

const typeTitle: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByRole('textbox', { name: '제목' }), ' 개정');
};

/** Unsaved changes keep the publication closed; the preview already shows them. */
export const UnsavedChanges: Story = {
  play: async (context) => {
    await typeTitle(context);
    await context.canvas.findByText('저장하지 않은 변경이 있습니다. 저장한 뒤 게시하세요.');
  },
};

export const Saved: Story = {
  beforeEach: () =>
    answerBff({
      [`/api/notices/${noticeDraft.id}`]: {
        notice: { ...noticeDraft, title: `${noticeDraft.title} 개정`, revision: 3 },
      },
    }),
  play: async (context) => {
    await typeTitle(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '저장' }));
    await context.canvas.findByText(/초안을 저장했습니다\./u);
  },
};

/** Another operator saved first: the API's conflict under the page title, the changes kept. */
export const SaveConflict: Story = {
  beforeEach: () => answerBff({ [`/api/notices/${noticeDraft.id}`]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await typeTitle(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '저장' }));
    await context.canvas.findByText(
      '이미 처리됐거나 지금 상태에서는 할 수 없는 작업입니다. 화면을 새로 고쳐 확인하세요.',
    );
  },
};

const confirm =
  (button: string, dialog: string): Play =>
  async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: button }));
    await canvas.findByRole('alertdialog', { name: dialog });
  };

export const PublishConfirm: Story = { play: confirm('지금 게시', '지금 게시') };

export const ScheduleConfirm: Story = {
  args: { notice: noticeMaintenanceDraft },
  play: confirm('게시 예약', '게시 예약'),
};

/** A maintenance that is over when the notice starts: allowed, with a warning in the confirmation. */
export const PublishConfirmOverMaintenance: Story = {
  args: { notice: noticeOverMaintenanceDraft },
  play: async (context) => {
    await confirm('지금 게시', '지금 게시')(context);
    await context.canvas.findByText(/점검이 이미 끝난 뒤입니다/u);
  },
};

export const Published: Story = {
  beforeEach: () =>
    answerBff({
      [`/api/notices/${noticeDraft.id}/publish`]: {
        notice: {
          ...noticeDraft,
          status: 'PUBLISHED',
          revision: 3,
          publishedAt: '2026-12-01T01:00:20.000Z',
          updatedAt: '2026-12-01T01:00:20.000Z',
        },
      },
    }),
  play: async (context) => {
    await confirm('지금 게시', '지금 게시')(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '게시하기' }));
    await context.canvas.findByText(/공지를 게시했습니다\./u);
  },
};

/** The start passed while the confirmation was open: the refusal stays in the dialog. */
export const PublishRefused: Story = {
  args: { notice: noticeMaintenanceDraft },
  beforeEach: () =>
    answerBff({
      [`/api/notices/${noticeMaintenanceDraft.id}/publish`]: bffFailure(400, 'invalid_request'),
    }),
  play: async (context) => {
    await confirm('게시 예약', '게시 예약')(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '예약하기' }));
    await context.canvas.findByText(/지금 시각에 맞지 않아/u);
  },
};

export const DiscardConfirm: Story = { play: confirm('초안 버리기', '초안 버리기') };

/** A menu link with unsaved changes asks before leaving. */
export const LeaveConfirm: Story = {
  play: async (context) => {
    const { canvas, userEvent } = context;
    await typeTitle(context);
    // Below 1024px the menu opens first (design guide ③).
    const menu = canvas.queryByRole('button', { name: '메뉴' });
    if (menu) await userEvent.click(menu);
    await userEvent.click((await canvas.findAllByRole('link', { name: '공지' }))[0]!);
    await canvas.findByRole('alertdialog', { name: '저장하지 않은 변경' });
  },
};

export const Scheduled: Story = { args: { notice: noticeScheduled } };

export const Live: Story = { args: { notice: noticeLive } };

export const WithdrawConfirm: Story = {
  args: { notice: noticeLive },
  play: confirm('공지 내리기', '공지 내리기'),
};

export const Ended: Story = { args: { notice: noticeEnded } };

export const Withdrawn: Story = { args: { notice: noticeWithdrawn } };

/** An operator with the edit permission alone writes the draft and does not publish it. */
export const EditOnly: Story = { args: { canPublish: false } };

/** The longest title, summary and names, without a space to break at. */
export const LongContent: Story = { args: { notice: noticeLong } };

export const Narrow: Story = {
  args: { notice: noticeMaintenanceDraft },
  globals: { viewport: { value: 'mobile390' } },
};

export const NarrowConfirm: Story = {
  args: { notice: noticeMaintenanceDraft },
  globals: { viewport: { value: 'mobile390' } },
  play: confirm('게시 예약', '게시 예약'),
};

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="공지" />,
  parameters: { consoleSession: activeAuditor },
};
