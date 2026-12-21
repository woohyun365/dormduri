import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { SettingsScreen } from '../components/SettingsScreen';
import type { SettingsAccount } from '../model/settingsRows';

// The settings hub (/settings) the bar's gear opens (Owner PC7-Q13), one column at every width
// (SET-Q4 A), with the account rows that left the arrival card (PC7-Q14). Round 4 (SET-Q10, SET-Q11): the profile, the
// blocks and the data request moved to the member's hub, so the hub keeps the account, the legal documents and the
// service's information.
const account: SettingsAccount = { email: 'student@kangwon.ac.kr' };

const meta = {
  title: 'Settings/Page/Hub',
  component: SettingsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '설정 hub(`/settings`). 상단 막대의 톱니가 열고, 계정·보안(로그인 이메일·비밀번호 변경·로그인한 기기·탈퇴하기), 약관·정책(이용약관·개인정보 처리방침), 정보(서비스 정보) 절과 로그아웃을 모든 창에서 한 열로 둡니다. 내 프로필·차단 관리·내 정보 열람·정정 요청은 막대 사람 아이콘의 내 정보에 있습니다.',
      },
    },
  },
  args: {
    account: { status: 'ready', value: account },
    unreadCount: 3,
    logout: 'idle',
    onLogout: fn(),
    onRetry: fn(),
    palette: 'dark',
  },
  argTypes: {
    logout: { control: 'radio', options: ['idle', 'pending', 'failed'] },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof SettingsScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
export const Loading: Story = { name: '불러오는 중', args: { account: { status: 'loading' } } };
export const Slow: Story = { name: '오래 걸림', args: { account: { status: 'slow' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { account: { status: 'unavailable' } },
};
export const LoggingOut: Story = { name: '로그아웃 중', args: { logout: 'pending' } };
export const LogoutFailed: Story = { name: '로그아웃 실패', args: { logout: 'failed' } };
