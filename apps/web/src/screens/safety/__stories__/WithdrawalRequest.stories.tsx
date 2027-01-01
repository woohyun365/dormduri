import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import '@/styles/authFont';
import { WithdrawalRequestScreen } from '../components/WithdrawalRequestScreen';

// A suspended or banned member asking the operators to delete the account, and the ways the request is not sent.
const meta = {
  title: 'Safety/Page/WithdrawalRequest',
  component: WithdrawalRequestScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '탈퇴 요청(`/restricted/withdrawal`). 정지된 회원은 스스로 탈퇴하지 못해 운영팀에 요청함. 탈퇴하기와 같은 이름과 설명의 줄로 처리 기한, 알아볼 수 없게 처리하는 것, 주고받은 채팅, 따로 보관하는 기록, 다시 가입, 이어지는 기록을 상자 없이 보고 확인 칸을 켜고 비밀번호를 다시 적은 뒤 보냄. 비밀번호가 틀리면 그 칸에서 말함. 켜기 전에는 보내기 단추가 회색으로 꺼져 있고 안내 글은 없음. 이유는 화면 읽기 프로그램에만 말함. 다른 이유로 보내지 못하면 비밀번호 칸과 단추 사이에서 말하고, 한도를 넘었으면 풀리는 시각까지 단추가 회색임(Owner 2026-12-31). 정지와 영구 정지의 글이 같아 처음부터 모두 보임. 보내면 개인정보 문의가 만들어지고 그 문의로 감.',
      },
    },
  },
  args: {
    bar: { logout: 'idle', onLogout: fn() },
    password: 'entered-again-1',
    onChange: fn(),
    onSubmit: fn(),
    startChecked: true,
    palette: 'light',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof WithdrawalRequestScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '확인함' };
export const Unchecked: Story = { name: '확인 전', args: { startChecked: false } };
export const Missing: Story = {
  name: '확인 전에 누름',
  args: { startChecked: false },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: '탈퇴 요청 보내기' }));
    await expect(canvas.getByRole('checkbox')).toHaveFocus();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};
export const WrongPassword: Story = {
  name: '비밀번호 틀림',
  args: { error: '비밀번호가 일치하지 않아요.' },
};
export const Sending: Story = { name: '보내는 중', args: { submit: { status: 'pending' } } };
export const Limited: Story = {
  name: '작성 한도',
  args: { submit: { status: 'limited', until: '12월 21일 오후 9:10', held: true } },
};
export const Failed: Story = { name: '받지 않음', args: { submit: { status: 'failed' } } };
export const Network: Story = { name: '연결 끊김', args: { submit: { status: 'network' } } };
export const Dark: Story = { name: '확인함 · dark', args: { palette: 'dark' } };
