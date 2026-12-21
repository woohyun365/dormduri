import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { NicknameScreen } from '../components/NicknameScreen';

// The nickname change with its own check and one question before it (Owner 2026-12-16).
const meta = {
  title: 'Settings/Page/Nickname',
  component: NicknameScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '닉네임 변경(`/me/nickname`). 지금 닉네임, 새 닉네임 칸 옆 중복 확인(가입과 같은 방식), 30일 규칙, 바꾸기 단추. 바꾸기는 확인을 통과한 닉네임만 받고, 새 닉네임과 30일 제한을 한 번 더 묻는 창을 연 뒤에 바꿉니다. 30일이 지나지 않았거나 시즌 등록 중이면 form 대신 이유와 날짜를 둡니다.',
      },
    },
  },
  args: {
    member: { status: 'ready', value: { nickname: '새벽의룸메', lock: { kind: 'open' } } },
    value: '',
    check: { status: 'unchecked' },
    submit: { status: 'idle' },
    onChange: fn(),
    onCheck: fn(),
    onSubmit: fn(),
    onConfirm: fn(),
    onCancel: fn(),
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof NicknameScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const typed = { value: '아침형인간' } as const;
const passed = { ...typed, check: { status: 'available' } } as const;

export const Empty: Story = { name: '빈 칸' };
export const EmptyLight: Story = { name: '빈 칸 · light', args: { palette: 'light' } };
export const Typed: Story = { name: '입력함', args: typed };
export const Checking: Story = {
  name: '확인 중',
  args: { ...typed, check: { status: 'checking' } },
};
export const Available: Story = { name: '사용할 수 있음', args: passed };
export const AvailableLight: Story = {
  name: '사용할 수 있음 · light',
  args: { ...passed, palette: 'light' },
};
export const Edited: Story = {
  name: '확인 뒤 고침',
  args: { value: '아침형인간2', check: { status: 'edited' } },
};
export const Required: Story = {
  name: '확인 전에 바꾸기',
  args: { ...typed, check: { status: 'required' } },
};
export const Format: Story = {
  name: '형식 오류',
  args: { value: '안녕hi', check: { status: 'rejected', error: 'format' } },
};
export const Taken: Story = {
  name: '이미 사용 중',
  args: { value: '새벽형', check: { status: 'rejected', error: 'taken' } },
};
export const NotAllowed: Story = {
  name: '쓸 수 없는 낱말',
  args: { value: '운영자1', check: { status: 'rejected', error: 'notAllowed' } },
};
export const Same: Story = {
  name: '지금과 같음',
  args: { value: '새벽의룸메', check: { status: 'rejected', error: 'same' } },
};
export const CheckFailed: Story = {
  name: '확인하지 못함',
  args: { ...typed, check: { status: 'failed' } },
};
export const Confirm: Story = {
  name: '바꿀지 묻는 창',
  args: { ...passed, submit: { status: 'confirming' } },
};
export const ConfirmLight: Story = {
  name: '바꿀지 묻는 창 · light',
  args: { ...passed, submit: { status: 'confirming' }, palette: 'light' },
};
export const Saving: Story = {
  name: '바꾸는 중',
  args: { ...passed, submit: { status: 'saving' } },
};
export const Failed: Story = {
  name: '바꾸지 못함',
  args: { ...passed, submit: { status: 'failed' } },
};
export const Saved: Story = {
  name: '바꿈',
  args: {
    member: { status: 'ready', value: { nickname: '아침형인간', lock: { kind: 'open' } } },
    submit: { status: 'saved', nextChange: '2027-01-15' },
  },
};
export const Cooldown: Story = {
  name: '30일 제한',
  args: {
    member: {
      status: 'ready',
      value: { nickname: '새벽의룸메', lock: { kind: 'cooldown', until: '2027-01-14' } },
    },
  },
};
export const SeasonLock: Story = {
  name: '시즌 등록 잠금',
  args: {
    member: { status: 'ready', value: { nickname: '새벽의룸메', lock: { kind: 'season' } } },
  },
};
export const Loading: Story = { name: '불러오는 중', args: { member: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { member: { status: 'unavailable' } },
};
