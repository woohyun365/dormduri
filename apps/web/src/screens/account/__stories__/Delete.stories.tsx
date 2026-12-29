import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { DeleteAccountDoneScreen, DeleteAccountScreen } from '../components/DeleteAccountScreen';
import { deleteCopy } from '../model/deleteCopy';

// Leaving the service (frame K). Dark is the default palette (Owner 2026-12-09); the product page follows the OS color
// setting (auto).
const meta = {
  title: 'Account/Page/Delete',
  component: DeleteAccountScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '탈퇴하기(`/account/delete`, 골격 K). 탈퇴 뒤 돔두리가 하는 일을 이름과 설명의 줄로 상자 없이 두고(Owner 2026-12-29) 비밀번호를 다시 받습니다. 시즌에 참여 중이면(409) 위에 한 줄씩 막힌 이유와 풀리는 때를 두고 입력·단추를 막습니다(Owner 2026-12-09). 재동의를 기다리는 회원도 이 화면은 열 수 있습니다(AU-R156). 운영 점검용 계정은 탈퇴가 거절되면(403) 단추 위에 그 이유를 두고 입력·단추는 그대로 둡니다(Owner 2026-12-16). 단추를 누르면 확인 창이 뜨고 거기서 확인해야 요청이 나갑니다. 창이 뜬 동안 뒤의 단추는 회색입니다(Owner 2026-12-26). 창에서 탈퇴하는 이유를 하나 고를 수 있고, 다시 누르면 해제되며, 고르지 않아도 됩니다(Owner 2026-12-27).',
      },
    },
  },
  args: {
    password: '',
    result: null,
    blocked: false,
    reason: null,
    submitting: false,
    focus: null,
    onChange: fn(),
    onSubmit: fn(),
    onReasonChange: fn(),
    onConfirm: fn(),
    onCancel: fn(),
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof DeleteAccountScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const WrongPassword: Story = {
  name: '비밀번호 틀림',
  args: { password: 'sample-password', error: deleteCopy.wrongPassword },
};
export const SeasonBlocked: Story = {
  name: '시즌 참여 중',
  args: { password: 'sample-password', blocked: true },
};
export const SeasonBlockedLight: Story = {
  name: '시즌 참여 중 · light',
  args: { password: 'sample-password', blocked: true, palette: 'light' },
};
export const Synthetic: Story = {
  name: '운영 점검용 계정(403)',
  args: { password: 'sample-password', synthetic: true },
};
export const Confirming: Story = {
  name: '확인 창',
  args: { password: 'sample-password', confirming: true },
};
export const ConfirmingLight: Story = {
  name: '확인 창 · light',
  args: { password: 'sample-password', confirming: true, palette: 'light' },
};
export const ReasonChosen: Story = {
  name: '확인 창 · 이유 고름',
  args: { password: 'sample-password', confirming: true, reason: 'HARD_TO_USE' },
};
export const ReasonChosenLight: Story = {
  name: '확인 창 · 이유 고름 · light',
  args: {
    password: 'sample-password',
    confirming: true,
    reason: 'HARD_TO_USE',
    palette: 'light',
  },
};
export const Submitting: Story = {
  name: '처리 중',
  args: { password: 'sample-password', reason: 'HARD_TO_USE', submitting: true },
};
export const Done: Story = {
  name: '탈퇴함',
  render: ({ palette }) => <DeleteAccountDoneScreen onHome={fn()} palette={palette} />,
};
export const DoneLight: Story = {
  name: '탈퇴함 · light',
  args: { palette: 'light' },
  render: ({ palette }) => <DeleteAccountDoneScreen onHome={fn()} palette={palette} />,
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
