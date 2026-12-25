import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import {
  NotificationsScreen,
  type InboxAnnouncement,
  type InboxList,
  type MarkAllState,
} from '../components/NotificationsScreen';
import {
  notificationCopy,
  notificationKindLines,
  restoredNicknameLines,
} from '../model/notificationCopy';
import type { NotificationRow } from '../model/notificationRows';

const inquiry = '/support/inquiries/t-104';
const rows: NotificationRow[] = [
  {
    id: 'n1',
    kind: 'SUPPORT_TICKET_REPLIED',
    subject: '시즌 신청서를 다시 고칠 수 있나요?',
    sender: '돔두리 운영팀',
    at: '12분 전',
    day: 'today',
    unread: true,
    path: inquiry,
  },
  {
    id: 'n2',
    kind: 'CHAT_THREAD_CREATED',
    sender: '조용한 너구리',
    at: '1시간 전',
    day: 'today',
    unread: true,
  },
  {
    id: 'n3',
    kind: 'REPORT_RECEIVED',
    sender: '돔두리',
    at: '12월 23일',
    day: 'yesterday',
    unread: true,
  },
  {
    id: 'n4',
    kind: 'SUPPORT_TICKET_CREATED',
    subject: '시즌 신청서를 다시 고칠 수 있나요?',
    sender: '돔두리',
    at: '12월 21일',
    day: 'week',
    unread: false,
    path: inquiry,
  },
  { id: 'n5', kind: 'UNKNOWN', at: '12월 14일', day: 'earlier', unread: false },
  {
    id: 'n6',
    kind: 'REPORT_RECEIVED',
    sender: '돔두리',
    at: '12월 2일',
    day: 'earlier',
    unread: false,
  },
];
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
    sender: '돔두리 운영팀',
    at: '12월 23일',
    day: 'yesterday',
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
const restoredNicknameRows = Object.values(restoredNicknameLines).map(
  (subject, index): NotificationRow => ({
    ...nicknameRow,
    id: `n${15 + index}`,
    kind: 'NICKNAME_RESTORED',
    subject,
    at: '방금',
    day: 'today',
    unread: true,
  }),
);
const nicknameRows = [...restoredNicknameRows, nicknameRow];

const list = (value: readonly NotificationRow[], changes: Partial<InboxList> = {}): InboxList => ({
  read: { status: 'ready', value: { rows: value, hasMore: false } },
  more: 'idle',
  ...changes,
});
const paged = (value: readonly NotificationRow[], more: InboxList['more'] = 'idle') =>
  list(value, { read: { status: 'ready', value: { rows: value, hasMore: true } }, more });
const waiting = (status: 'loading' | 'slow' | 'unavailable') => list([], { read: { status } });
const unreadOf = (value: readonly NotificationRow[]) => value.filter((row) => row.unread);
const readAll = (value: readonly NotificationRow[]) =>
  value.map((row) => ({ ...row, unread: false }));

const meta = {
  title: 'Notifications/Page/Inbox',
  component: NotificationsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '알림함(`/notifications`). 날짜 묶음(오늘·어제·이번 주·이전) 아래 최신순, 전체·안 읽음 tab(안 읽음 수는 종의 수와 같은 서비스 값), 모두 읽음, 20개씩 더 보기. 문의 알림은 그 문의를, 신고 알림은 그 신고를, 조치·프로필 안내 알림은 그 조치 기록을 열고, 여는 화면이 아직 없는 대화 알림은 누르면 읽음 표시만 함. 보는 동안 온 알림은 맨 위에 더해지고 초점은 옮기지 않음.',
      },
    },
  },
  args: { all: list(rows), unread: list(unreadOf(rows)), unreadCount: 3, palette: 'dark' },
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
export const AllRead: Story = {
  name: '모두 읽음',
  args: { all: list(readAll(rows)), unread: list([]), unreadCount: 0 },
};
export const Empty: Story = {
  name: '빈 상태',
  args: { all: list([]), unread: list([]), unreadCount: 0 },
};
export const Loading: Story = { name: '불러오는 중', args: { all: waiting('loading') } };
export const Slow: Story = { name: '느린 연결', args: { all: waiting('slow') } };
export const Unavailable: Story = { name: '못 불러옴', args: { all: waiting('unavailable') } };
export const Marking: Story = { name: '모두 읽음 표시하는 중', args: { markAll: 'pending' } };
export const ReadFailed: Story = { name: '읽음 표시 실패', args: { readFailed: 'n3' } };
export const MarkFailed: Story = { name: '모두 읽음 실패', args: { markAll: 'failed' } };
export const More: Story = { name: '더 보기', args: { all: paged(rows) } };
export const LoadingMore: Story = { name: '더 불러오는 중', args: { all: paged(rows, 'pending') } };
export const MoreFailed: Story = { name: '더 불러오지 못함', args: { all: paged(rows, 'failed') } };

// The flows: the story keeps the state the controller would, and a wait stands for the service's answer.
function InboxFlow(args: Parameters<typeof NotificationsScreen>[0]) {
  const [value, setValue] = useState<readonly NotificationRow[]>(rows);
  const [hasMore, setHasMore] = useState(true);
  const [more, setMore] = useState<InboxList['more']>('idle');
  const [markAll, setMarkAll] = useState<MarkAllState>('idle');
  const [announcement, setAnnouncement] = useState<InboxAnnouncement>();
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
  name: '흐름 · 새 알림, 읽음, 더 보기',
  render: (args) => <InboxFlow {...args} />,
};
