import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { ArrivalScreen } from '../components/ArrivalScreen';

// Where a member lands after logging in until the Main screens open (/account, plan D-AS4), in frame K. Dark is
// the default palette (Owner C-Q12); the product page follows the OS color setting (auto). The words are drafts
// for the Owner's second visual review.
const meta = {
  title: 'Account/Page/Arrival',
  component: ArrivalScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '로그인 뒤 도착 화면(골격 K, `/account`). Main이 열릴 때까지 매칭 준비 중 안내와 로그아웃 하나를 둡니다. 로그아웃이 서비스에 닿지 못하면 알림과 함께 단추를 다시 둡니다. 제품은 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: { logout: 'idle', onLogout: fn(), palette: 'dark' },
  argTypes: {
    logout: { control: 'radio', options: ['idle', 'pending', 'failed'] },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ArrivalScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const LoggingOut: Story = { name: '로그아웃 중', args: { logout: 'pending' } };
export const LogoutFailed: Story = { name: '로그아웃 실패', args: { logout: 'failed' } };
export const LogoutFailedLight: Story = {
  name: '로그아웃 실패 · light',
  args: { logout: 'failed', palette: 'light' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
