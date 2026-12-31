import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { authRootProps } from '@/screens/ui/form';
import { AccountMenu } from '../../components/AccountMenu';

// The settings' menu left of the page from lg (Owner 2026-12-28): the page the member is on in heavy ink, leaving the
// service apart in danger words.
const meta = {
  title: 'Account/Components/Account Menu',
  component: AccountMenu,
  tags: ['knu-layer', 'autodocs'],
  decorators: [
    (Story, { args }) => {
      const { className, ...root } = authRootProps(
        (args as { palette?: 'dark' | 'light' }).palette ?? 'dark',
      );
      return (
        <div {...root} className={`${className} w-56 p-4`}>
          <Story />
        </div>
      );
    },
  ],
  args: { current: 'password' },
  argTypes: {
    current: {
      control: 'radio',
      options: ['account', 'password', 'recoveryEmail', 'devices', 'about', 'delete'],
    },
  },
} satisfies Meta<typeof AccountMenu>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Password: Story = { name: '비밀번호 변경에 있음' };
export const RecoveryEmail: Story = {
  name: '복구 이메일에 있음',
  args: { current: 'recoveryEmail' },
};
export const Devices: Story = { name: '로그인한 기기에 있음', args: { current: 'devices' } };
export const Delete: Story = { name: '탈퇴하기에 있음', args: { current: 'delete' } };
