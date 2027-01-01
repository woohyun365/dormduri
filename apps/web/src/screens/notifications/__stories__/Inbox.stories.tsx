import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import { usePicking } from '@/hooks/usePicking';
import type { Picking } from '@/screens/ui/list';
import type { MarkAllState } from '../components/NotificationRows';
import {
  NotificationsScreen,
  type InboxAnnouncement,
  type InboxList,
  type InboxTab,
} from '../components/NotificationsScreen';
import { notificationCopy, notificationKindLines } from '../model/notificationCopy';
import type { NotificationRow } from '../model/notificationRows';
import { rows } from './rows';

const olderRows: NotificationRow[] = [
  {
    id: 'n7',
    kind: 'SUPPORT_TICKET_REPLIED',
    subject: '학교 메일을 바꿨어요',
    sender: '돔두리 운영팀',
    at: '11월 28일',
    day: 'earlier',
    unread: false,
    path: '/support/inquiries/t-88',
  },
  {
    id: 'n8',
    kind: 'SUPPORT_TICKET_CREATED',
    subject: '학교 메일을 바꿨어요',
    sender: '돔두리',
    at: '11월 27일',
    day: 'earlier',
    unread: false,
    path: '/support/inquiries/t-88',
  },
];

const resolvedRow: NotificationRow = {
  id: 'n9',
  kind: 'SUPPORT_TICKET_RESOLVED',
  subject: '학교 메일을 바꿨어요',
  sender: '돔두리 운영팀',
  at: '방금',
  day: 'today',
  unread: true,
  path: '/support/inquiries/t-88',
};

const safetyRows: NotificationRow[] = [
  {
    id: 'n13',
    kind: 'ENFORCEMENT_LIFTED',
    sender: '돔두리 운영팀',
    at: '방금',
    day: 'today',
    unread: true,
    path: '/account/records/measures/sanction.s-1',
  },
  {
    id: 'n10',
    kind: 'ENFORCEMENT_APPLIED',
    sender: '돔두리 운영팀',
    at: '방금',
    day: 'today',
    unread: true,
    path: '/account/records/measures/sanction.s-1',
  },
  {
    id: 'n11',
    kind: 'PROFILE_FEEDBACK',
    sender: '돔두리 운영팀',
    at: '1시간 전',
    day: 'today',
    unread: true,
    path: '/account/records/measures/sanction.s-2',
  },
  {
    id: 'n12',
    kind: 'REPORT_RESOLVED',
    subject: '대화 메시지 · 푸른고래님 신고',
    sender: '돔두리 운영팀',
    at: '12월 23일',
    day: 'week',
    unread: false,
    path: '/account/records/reports/r-1',
  },
];

const nicknameRow: NotificationRow = {
  id: 'n14',
  kind: 'NICKNAME_ENFORCED',
  sender: '돔두리 운영팀',
  at: '12월 20일',
  day: 'earlier',
  unread: false,
  path: '/account/records/measures/content-measure.m-1',
};
const restoredNicknameRows = (
  ['RESTORED', 'KEPT_MEMBER_CHOICE', 'KEPT_ORIGINAL_TAKEN'] as const
).map((nickname, index): NotificationRow => ({
  ...nicknameRow,
  id: `n${15 + index}`,
  kind: 'NICKNAME_RESTORED',
  nickname,
  at: '방금',
  day: 'today',
  unread: true,
}));
const nicknameRows = [...restoredNicknameRows, nicknameRow];

const appealRow: NotificationRow = {
  ...resolvedRow,
  id: 'n18',
  kind: 'SUPPORT_APPEAL_RESOLVED',
  subject: undefined,
};

/** One row of every kind. */
const kindRows: NotificationRow[] = [
  ...rows.slice(0, 5),
  resolvedRow,
  appealRow,
  ...safetyRows,
  nicknameRow,
  ...restoredNicknameRows.slice(0, 1),
].map((row, index) => ({ ...row, at: '12월 14일', day: 'earlier', unread: index % 2 === 0 }));

const list = (value: readonly NotificationRow[], changes: Partial<InboxList> = {}): InboxList => ({
  read: { status: 'ready', value: { rows: value, hasMore: false } },
  more: 'idle',
  ...changes,
});
const paged = (value: readonly NotificationRow[], more: InboxList['more'] = 'idle') =>
  list(value, { read: { status: 'ready', value: { rows: value, hasMore: true } }, more });
const waiting = (status: 'loading' | 'unavailable') => list([], { read: { status } });
const unreadOf = (value: readonly NotificationRow[]) => value.filter((row) => row.unread);
const readAll = (value: readonly NotificationRow[]) =>
  value.map((row) => ({ ...row, unread: false }));

const noop = () => undefined;
/** The picking as a screen is given it, with these rows picked. */
const picking = (ids: readonly string[] | null, state: Picking['state'] = 'idle'): Picking => ({
  picked: ids && new Set(ids),
  all: false,
  state,
  removals: 0,
  onStart: noop,
  onCancel: noop,
  onPick: noop,
  onPickAll: noop,
  onAsk: noop,
  onKeep: noop,
  onConfirm: noop,
});

const meta = {
  title: 'Notifications/Page/Inbox',
  component: NotificationsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '알림함(`/notifications`). 같은 문의·신고의 알림은 한 줄. 왼쪽 원의 그림은 종류(대화는 상대 닉네임 첫 글자), 문장은 활동 이름으로 시작. 날짜 묶음(오늘·이번 주·이전) 아래 최신순, 전체·안 읽음 tab(안 읽음 수는 종의 수와 같은 서비스 값), 모두 읽음, 20개씩 더 보기. 지우기를 누르면 열린 tab의 줄마다 체크 칸이 나오고(안 읽은 줄도), 아래 단추로 한 번 묻고 지움. 문의 알림은 그 문의를, 신고 알림은 그 신고를, 조치·프로필 안내 알림은 그 조치 기록을 열고, 여는 화면이 아직 없는 대화 알림은 누르면 읽음 표시만 함. 보는 동안 온 알림은 맨 위에 더해지고 초점은 옮기지 않음.',
      },
    },
  },
  args: {
    all: list(rows),
    unread: list(unreadOf(rows)),
    unreadCount: 3,
    picking: picking(null),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof NotificationsScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = { name: '목록' };
export const InquiryEnded: Story = {
  name: '문의 처리 끝',
  args: {
    all: list([resolvedRow, ...olderRows]),
    unread: list([resolvedRow]),
    unreadCount: 1,
  },
};
export const Safety: Story = {
  name: '신고 결과·조치·프로필 안내',
  args: { all: list(safetyRows), unread: list(unreadOf(safetyRows)), unreadCount: 3 },
};
export const Nickname: Story = {
  name: '닉네임 변경과 취소',
  args: { all: list(nicknameRows), unread: list(unreadOf(nicknameRows)), unreadCount: 3 },
};
export const Kinds: Story = {
  name: '모든 종류',
  args: { all: list(kindRows), unread: list(unreadOf(kindRows)), unreadCount: 7 },
};
export const AllRead: Story = {
  name: '모두 읽음',
  args: { all: list(readAll(rows)), unread: list([]), unreadCount: 0 },
};
export const Empty: Story = {
  name: '빈 상태',
  args: { all: list([]), unread: list([]), unreadCount: 0 },
};
export const Loading: Story = { name: '불러오는 중', args: { all: waiting('loading') } };
export const Unavailable: Story = { name: '못 불러옴', args: { all: waiting('unavailable') } };
export const Marking: Story = { name: '모두 읽음 표시하는 중', args: { markAll: 'pending' } };
export const ReadFailed: Story = { name: '읽음 표시 실패', args: { readFailed: 'n3' } };
export const MarkFailed: Story = { name: '모두 읽음 실패', args: { markAll: 'failed' } };
export const More: Story = { name: '더 보기', args: { all: paged(rows) } };
export const LoadingMore: Story = { name: '더 불러오는 중', args: { all: paged(rows, 'pending') } };
export const MoreFailed: Story = { name: '더 불러오지 못함', args: { all: paged(rows, 'failed') } };

const ofKinds = { all: list(kindRows), unread: list(unreadOf(kindRows)), unreadCount: 7 };
const firstTwo = kindRows.slice(0, 2).map(({ id }) => id);
export const PickingNone: Story = {
  name: '지우기 · 아직 고르지 않음',
  args: { ...ofKinds, picking: picking([]) },
};
export const PickingSome: Story = {
  name: '지우기 · 둘을 고름',
  args: { ...ofKinds, picking: picking(firstTwo) },
};
export const PickingAsks: Story = {
  name: '지우기 · 확인 창',
  args: { ...ofKinds, picking: picking(firstTwo, 'asking') },
};
export const PickingFailed: Story = {
  name: '지우기 · 지우지 못함',
  args: { ...ofKinds, picking: picking(firstTwo, 'unreached') },
};
export const PickedAllRead: Story = {
  name: '지우기 · 읽은 것을 모두 지움(더 있음)',
  args: { all: paged([]), unread: list([]), picking: picking(null) },
};

// The flows: the story keeps the state the controller would, and a wait stands for the service's answer.
function InboxFlow(args: Parameters<typeof NotificationsScreen>[0]) {
  const [value, setValue] = useState<readonly NotificationRow[]>(rows);
  const [hasMore, setHasMore] = useState(true);
  const [more, setMore] = useState<InboxList['more']>('idle');
  const [markAll, setMarkAll] = useState<MarkAllState>('idle');
  const [announcement, setAnnouncement] = useState<InboxAnnouncement>();
  const [tab, setTab] = useState<InboxTab>('all');
  const picks = usePicking(
    (tab === 'all' ? value : unreadOf(value)).map(({ id }) => id),
    async (ids) => {
      await new Promise((done) => setTimeout(done, 900));
      setValue((current) => current.filter(({ id }) => !ids.includes(id)));
      return 'done';
    },
  );
  const arrive = () => {
    const id = `new-${value.length}`;
    setValue([
      {
        id,
        kind: 'SUPPORT_TICKET_REPLIED',
        subject: '로그인 메일이 오지 않아요',
        sender: '돔두리 운영팀',
        at: '방금',
        day: 'today',
        unread: true,
        path: '/support/inquiries/t-105',
      },
      ...value,
    ]);
    setAnnouncement({
      id,
      text: notificationCopy.arrived(notificationKindLines.SUPPORT_TICKET_REPLIED),
    });
  };
  return (
    <>
      <NotificationsScreen
        {...args}
        all={{
          ...(hasMore ? paged(value, more) : list(value)),
          onMore: () => {
            setMore('pending');
            setTimeout(() => {
              setValue((current) => [...current, ...olderRows]);
              setHasMore(false);
              setMore('idle');
            }, 900);
          },
        }}
        unread={list(unreadOf(value))}
        unreadCount={unreadOf(value).length}
        markAll={markAll}
        announcement={announcement}
        picking={picks}
        tab={tab}
        onTab={setTab}
        onRead={(id) =>
          setValue((current) =>
            current.map((row) => (row.id === id ? { ...row, unread: false } : row)),
          )
        }
        onMarkAll={() => {
          setMarkAll('pending');
          setTimeout(() => {
            setValue(readAll);
            setMarkAll('idle');
            setAnnouncement({ id: 'marked', text: notificationCopy.marked });
          }, 900);
        }}
      />
      <button
        type="button"
        onClick={arrive}
        className="fixed right-4 bottom-4 rounded-full border border-stroke-subtle bg-layer-default px-4 py-2 text-body-sm text-fg-neutral"
      >
        story: 새 알림 보내기
      </button>
    </>
  );
}

export const Flow: Story = {
  name: '흐름 · 새 알림, 읽음, 더 보기, 지우기',
  render: (args) => <InboxFlow {...args} />,
};
