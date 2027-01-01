import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useCallback, useState } from 'react';
import { usePageRead } from '@/hooks/usePageRead';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import '@/styles/authFont';
import { NoticesScreen, type MoreRead } from '../components/NoticesScreen';
import type { NoticePage } from '../model/noticeRows';
import { maintenance, moreNoticeRows, noticeRows } from './fixtures';

// The public notice list for a member (frame A) and for someone not logged in (one column), the kind filter, its empty and
// read states, the revision line over the bar, and more under the list.
const meta = {
  title: 'Notices/Page/List',
  component: NoticesScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '공지 목록(`/notices`, 공개). 최신 순으로 게시한 달마다 묶고, 위에 종류 줄, 행은 종류(색 글자)·게시일, 제목, 요약. 상자 없이 줄 사이에 선만 둠. 로그인 안 함은 뒤로 화살표 없이 막대의 로그인.',
      },
    },
  },
  args: {
    viewer: { signedIn: true, unreadCount: 3 },
    notices: { status: 'ready', value: { rows: noticeRows, hasMore: false } },
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof NoticesScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Member: Story = { name: '회원' };
export const SignedOut: Story = {
  name: '로그인 안 함',
  args: { viewer: { signedIn: false, returnTo: '/notices' } },
};
export const OneKind: Story = {
  name: '종류 하나',
  args: {
    severity: 'MAINTENANCE',
    notices: { status: 'ready', value: { rows: [maintenance], hasMore: false } },
  },
};
export const EmptyKind: Story = {
  name: '빈 종류',
  args: { severity: 'CRITICAL', notices: { status: 'ready', value: { rows: [], hasMore: false } } },
};
export const Empty: Story = {
  name: '빈 상태',
  args: { notices: { status: 'ready', value: { rows: [], hasMore: false } } },
};
export const Loading: Story = { name: '불러오는 중', args: { notices: { status: 'loading' } } };
export const Changing: Story = {
  name: '종류를 바꾸는 중(앞 목록을 둠)',
  args: { severity: 'CRITICAL', listed: null, changing: true },
};
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { notices: { status: 'unavailable' } },
};
export const SignedOutUnavailable: Story = {
  name: '로그인 안 함 · 못 불러옴',
  args: {
    viewer: { signedIn: false, returnTo: '/notices' },
    notices: { status: 'unavailable' },
  },
};
export const RevisionLine: Story = {
  name: '개정 예고 띠',
  args: {
    revisionNotices: [
      {
        kind: 'PRIVACY_POLICY',
        versionKey: '2027-01-15',
        status: 'scheduled',
        appliesFrom: '2027-01-15',
        appliesUntil: null,
        changeSummary: '보존 기간 표를 새로 정리해요.',
        consentRequired: false,
      },
    ],
  },
};
export const MoreFailed: Story = {
  name: '더 불러오지 못함',
  args: {
    more: 'failed',
    notices: { status: 'ready', value: { rows: noticeRows, hasMore: true } },
  },
};
export const HasMore: Story = {
  name: '더 보기 있음',
  args: { notices: { status: 'ready', value: { rows: noticeRows, hasMore: true } } },
};

const speeds = [
  { name: '빠름 0.1초', ms: 100, kind: null },
  { name: '보통 1.5초', ms: 1_500, kind: 'WARNING' },
  { name: '느림 7초', ms: 7_000, kind: 'CRITICAL' },
] as const;
type Speed = (typeof speeds)[number];

function SpeedRead({ speed, ...args }: Parameters<typeof NoticesScreen>[0] & { speed: Speed }) {
  const read = useCallback(
    async () =>
      new Promise<{ ok: true; data: NoticePage }>((resolve) => {
        setTimeout(
          () => resolve({ ok: true, data: { rows: noticeRows, hasMore: false } }),
          speed.ms,
        );
      }),
    [speed],
  );
  const { state, stale, retry } = usePageRead(read, { keep: 'never' });
  return (
    <NoticesScreen
      {...args}
      severity={speed.kind}
      notices={state}
      changing={stale}
      onRetry={retry}
    />
  );
}

// The page's own read hook at three speeds, opened anew or with the list before kept.
function SpeedDemo(args: Parameters<typeof NoticesScreen>[0]) {
  const [speed, setSpeed] = useState<Speed>(speeds[1]);
  const [opened, setOpened] = useState(0);
  return (
    <>
      <div className="flex flex-wrap gap-2 bg-layer-basement p-3 text-fg-neutral">
        {speeds.map((item) => (
          <span key={item.name} className="flex flex-wrap gap-1">
            <button
              type="button"
              className={`${secondaryButton} max-w-full`}
              onClick={() => {
                setSpeed(item);
                setOpened((count) => count + 1);
              }}
            >
              {item.name} · 새로 열기
            </button>
            <button
              type="button"
              className={`${secondaryButton} max-w-full`}
              onClick={() => setSpeed(item)}
            >
              {item.name} · 종류만 바꾸기
            </button>
          </span>
        ))}
      </div>
      <SpeedRead key={opened} {...args} speed={speed} />
    </>
  );
}

export const Speeds: Story = {
  name: '흐름 · 빠름·보통·느림',
  render: (args) => <SpeedDemo {...args} />,
};

function MoreFlowDemo(args: Parameters<typeof NoticesScreen>[0]) {
  const [page, setPage] = useState<NoticePage>({ rows: noticeRows, hasMore: true });
  const [more, setMore] = useState<MoreRead>('idle');
  return (
    <NoticesScreen
      {...args}
      notices={{ status: 'ready', value: page }}
      more={more}
      onMore={() => {
        setMore('pending');
        setTimeout(() => {
          setPage({ rows: moreNoticeRows, hasMore: false });
          setMore('idle');
        }, 900);
      }}
    />
  );
}

export const MoreFlow: Story = {
  name: '흐름 · 더 보기',
  render: (args) => <MoreFlowDemo {...args} />,
};
