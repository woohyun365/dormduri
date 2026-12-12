import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { SessionRecoveryScreen } from '../components/SessionRecoveryScreen';

// The login state could not be confirmed on a service or account page, in frame H. The product page follows the OS color setting (auto); the dark and light stories show each palette.
const meta = {
  title: 'Auth/Page/Session Recovery',
  component: SessionRecoveryScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '서비스·계정 화면에서 로그인 상태를 확인하지 못했을 때(골격 H). "다시 확인"은 controller에 session을 다시 확인하게 하고, 로그아웃은 두지 않습니다. 확인하는 동안 단추가 그 말을 하고, 또 실패하면 단추 위에 알립니다. 제품은 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: { onRetry: fn(), palette: 'dark' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof SessionRecoveryScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
export const Checking: Story = { name: '확인하는 중', args: { check: 'running' } };
export const FailedAgain: Story = { name: '다시 실패', args: { check: 'failed-again' } };
export const FailedAgainLight: Story = {
  name: '다시 실패 light',
  args: { check: 'failed-again', palette: 'light' },
};
