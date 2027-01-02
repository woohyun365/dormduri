import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { GENDER_OPTIONS } from '@/screens/ui/model/academicOptions';
import { CorrectionScreen } from '../components/CorrectionScreen';

// The correction of the gender, which an operator opens once.
const meta = {
  title: 'Settings/Page/Gender',
  component: CorrectionScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '성별 정정(`/me/profile/gender`). 운영자가 기회를 연 회원만 한 번 고칩니다. 지금 성별이 선택 칸 하나에 크게 있고 그 자리에서 고릅니다. 정정하기는 한 번 더 묻는 창을 연 뒤에 저장하고, 기회가 없거나 시즌에 등록한 동안은 고르는 칸 대신 자물쇠 그림과 이유를 둡니다.',
      },
    },
  },
  args: {
    field: 'gender',
    member: { status: 'ready', value: { current: '여성', block: null } },
    options: GENDER_OPTIONS,
    value: 'F',
    submit: { status: 'idle' },
    onChange: fn(),
    onSubmit: fn(),
    onConfirm: fn(),
    onCancel: fn(),
    onRetry: fn(),
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof CorrectionScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
export const Picked: Story = { name: '고름', args: { value: 'M' } };
export const Same: Story = { name: '지금과 같음', args: { error: 'same' } };
export const Confirm: Story = {
  name: '정정할지 묻는 창',
  args: { value: 'M', submit: { status: 'confirming' } },
};
export const ConfirmLight: Story = {
  name: '정정할지 묻는 창 · light',
  args: { value: 'M', submit: { status: 'confirming' }, palette: 'light' },
};
export const Saved: Story = {
  name: '정정함',
  args: {
    member: { status: 'ready', value: { current: '남성', block: null } },
    submit: { status: 'saved' },
  },
};
export const Refused: Story = {
  name: '저장 거절(기회 없음)',
  args: { value: 'M', submit: { status: 'blocked', reason: 'OPERATOR_GRANT_REQUIRED' } },
};
export const SeasonLock: Story = {
  name: '시즌 등록 중',
  args: {
    member: {
      status: 'ready',
      value: { current: '여성', block: 'CURRENT_SEASON_REGISTRATION_LOCK' },
    },
  },
};
