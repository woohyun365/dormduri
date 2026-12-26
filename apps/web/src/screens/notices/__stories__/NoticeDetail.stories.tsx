import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { NoticeDetailScreen } from '../components/NoticeDetailScreen';
import { criticalDetail, infoDetail, maintenanceDetail, noticeRows } from './fixtures';

// One notice of each kind, for a member and for someone not logged in, one that cannot be shown, and its read states. From
// 2xl (1536px) the notices' list stands beside the notice (Owner OUX-Q16), with its own read states.
const meta = {
  title: 'Notices/Page/Detail',
  component: NoticeDetailScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '공지 상세(`/notices/[noticeId]`, 공개). 위에 종류 배지와 게시일·노출 끝, 점검이면 점검 시간, 본문은 운영자가 쓴 문단 그대로, 늘 보이는 "← 공지사항". 기간이 끝났거나 내려간 공지는 찾을 수 없음과 목록으로. 2xl(1536px)부터 왼쪽에 공지 목록(지금 보는 공지 표시)이 함께 보임.',
      },
    },
  },
  args: {
    viewer: { signedIn: true, unreadCount: 3 },
    notice: { status: 'ready', value: maintenanceDetail },
    list: { status: 'ready', value: { rows: noticeRows, hasMore: true } },
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof NoticeDetailScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Maintenance: Story = { name: '점검' };
export const Critical: Story = {
  name: '중요 · 고친 공지',
  args: { notice: { status: 'ready', value: criticalDetail } },
};
export const Info: Story = {
  name: '공지 · 끝 없음',
  args: { notice: { status: 'ready', value: infoDetail } },
};
export const SignedOut: Story = {
  name: '로그인 안 함',
  args: { viewer: { signedIn: false, returnTo: '/notices/n-12' } },
};
export const Missing: Story = { name: '찾을 수 없음', args: { notice: { status: 'missing' } } };
export const Loading: Story = { name: '불러오는 중', args: { notice: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { notice: { status: 'unavailable' } },
};
export const ListLoading: Story = {
  name: '옆 목록 불러오는 중',
  args: { list: { status: 'loading' } },
};
export const ListSlow: Story = { name: '옆 목록 느린 연결', args: { list: { status: 'slow' } } };
export const ListUnavailable: Story = {
  name: '옆 목록 못 불러옴',
  args: { list: { status: 'unavailable' } },
};
