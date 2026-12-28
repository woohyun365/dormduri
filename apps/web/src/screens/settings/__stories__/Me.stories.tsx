import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { MeScreen } from '../components/MeScreen';

// The member's own hub (/me) the bar's person icon opens before the gear (Owner 2026-12-16): the
// profile as the one way in to it, the blocks and the data request.
const meta = {
  title: 'Settings/Page/Me',
  component: MeScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '내 정보 hub(`/me`). 막대의 사람 아이콘(톱니 앞)이 열고, 위에 프로필 카드(닉네임·캠퍼스·단과대 → 내 프로필), 그 아래 차단 관리와 내 정보 열람·정정 요청을 둡니다. 설정은 막대의 톱니로 갑니다.',
      },
    },
  },
  args: {
    me: { status: 'ready', value: { nickname: '새벽의룸메', campus: '춘천', college: 'IT대' } },
    onRetry: fn(),
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof MeScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Hub: Story = { name: '내 정보 hub' };
export const HubLight: Story = { name: '내 정보 hub · light', args: { palette: 'light' } };
export const NoUnread: Story = { name: '안 읽은 알림 없음', args: { unreadCount: 0 } };
export const Loading: Story = { name: '불러오는 중', args: { me: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { me: { status: 'unavailable' } },
};
