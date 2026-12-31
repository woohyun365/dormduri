import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import '@/styles/authFont';
import { DeleteAccountDoneScreen, DeleteAccountScreen } from '../components/DeleteAccountScreen';
import { deleteCopy } from '../model/deleteCopy';

// Leaving the service. Dark is the default palette (Owner 2026-12-09); the product page follows the OS color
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
          "탈퇴하기(`/account/delete`). 탈퇴 뒤 돔두리가 하는 일을 이름과 설명의 줄로 상자 없이 두고(Owner 2026-12-29), 가는 선 아래에서 확인 칸을 켜고 비밀번호를 다시 받습니다. 켜기 전에는 단추가 회색이고 이유는 화면 읽기 프로그램에만 말합니다(Owner 2026-12-31). 서비스가 받지 않은 이유는 단추 바로 위의 글입니다. 시즌에 참여 중이면(409) 거기에 한 줄씩 막힌 이유와 풀리는 때를 두고 확인 칸·입력·단추를 막습니다(Owner 2026-12-09). 재동의를 기다리는 회원도 이 화면은 열 수 있습니다(AU-R156). 운영 점검용 계정은 탈퇴가 거절되면(403) 이유를 두고 확인 칸·입력·단추를 막습니다(Owner 2026-12-31). 단추를 누르면 확인 창이 뜨고 거기서 확인해야 요청이 나갑니다. 창이 뜬 동안 뒤의 단추는 회색입니다(Owner 2026-12-26). 창에서 탈퇴하는 이유를 하나 고를 수 있고, 다시 누르면 해제되며, 고르지 않아도 됩니다(Owner 2026-12-27). '그 밖의 이유'를 고르면 바로 아래에 200자까지 쓰는 칸이 생기고, 쓰지 않아도 됩니다. 시행 중인 처리방침이 이 글을 적고 있지 않으면 칸이 없습니다(Owner 2026-12-31).",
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
    onNoteChange: fn(),
    onConfirm: fn(),
    onCancel: fn(),
    unreadCount: 3,
    startChecked: true,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof DeleteAccountScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Unchecked: Story = {
  name: '확인 전',
  args: { startChecked: false, palette: 'light' },
};
export const UncheckedPressed: Story = {
  name: '확인 전에 누름',
  args: { startChecked: false, password: 'sample-password', palette: 'light' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: deleteCopy.submit }));
    await expect(canvas.getByRole('checkbox')).toHaveFocus();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};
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
export const Failed: Story = {
  name: '받지 않음(500)',
  args: {
    password: 'sample-password',
    result: { kind: 'server', waitSeconds: 0 },
    palette: 'light',
  },
};
export const Throttled: Story = {
  name: '반복 제한(429)',
  args: {
    password: 'sample-password',
    result: { kind: 'throttled', waitSeconds: 42 },
    palette: 'light',
  },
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
export const NoteEmpty: Story = {
  name: '확인 창 · 그 밖의 이유',
  args: {
    password: 'sample-password',
    confirming: true,
    reason: 'OTHER',
    note: '',
    palette: 'light',
  },
};
export const NoteWritten: Story = {
  name: '확인 창 · 그 밖의 이유에 쓴 글',
  args: {
    password: 'sample-password',
    confirming: true,
    reason: 'OTHER',
    note: '채팅 알림이 늦게 와서 답을 놓친 적이 많았어요. 알림을 고를 수 있으면 다시 쓸 것 같아요.',
    palette: 'light',
  },
};
export const NoteWrittenDark: Story = {
  name: '확인 창 · 그 밖의 이유에 쓴 글 · dark',
  args: { ...NoteWritten.args, palette: 'dark' },
};
export const NoteChoosing: Story = {
  name: '확인 창 · 그 밖의 이유를 고르고 쓰기',
  args: { password: 'sample-password', confirming: true, note: '', palette: 'light' },
  render: function Render(args) {
    const [reason, setReason] = useState(args.reason);
    const [note, setNote] = useState(args.note ?? '');
    return (
      <DeleteAccountScreen
        {...args}
        reason={reason}
        note={note}
        onReasonChange={setReason}
        onNoteChange={setNote}
      />
    );
  },
};
export const NotNoted: Story = {
  name: '확인 창 · 그 밖의 이유 · 글을 받지 않는 동안',
  args: {
    password: 'sample-password',
    confirming: true,
    reason: 'OTHER',
    note: null,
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
