import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { CAMPUS_OPTIONS, collegeOptions } from '@/screens/ui/model/academicOptions';
import { CorrectionScreen } from '../components/CorrectionScreen';

// The correction of the campus, with a college of the new one, which an operator opens once.
const meta = {
  title: 'Settings/Page/Campus',
  component: CorrectionScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '캠퍼스 정정(`/me/profile/campus`). 운영자가 기회를 연 회원만 한 번 고칩니다. 지금 캠퍼스가 선택 칸 하나에 크게 있고, 다른 캠퍼스를 고르면 그 아래에 새 캠퍼스의 단과대를 고르는 칸이 나옵니다. 정정하기는 한 번 더 묻는 창을 연 뒤에 저장하고, 기회가 없거나 시즌에 등록한 동안은 고르는 칸 대신 자물쇠 그림과 이유를 둡니다.',
      },
    },
  },
  args: {
    field: 'campus',
    member: { status: 'ready', value: { current: '춘천캠퍼스', block: null } },
    options: CAMPUS_OPTIONS,
    value: 'CHUNCHEON',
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

const options = collegeOptions('SAMCHEOK');
const college = { options, value: null, onChange: fn() };
const picked = { value: 'SAMCHEOK', college: { ...college, value: options[0]!.value } };

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
export const Same: Story = { name: '지금과 같음', args: { error: 'same' } };
export const NewCampus: Story = {
  name: '새 캠퍼스를 고름',
  args: { value: 'SAMCHEOK', college },
};
export const NewCampusLight: Story = {
  name: '새 캠퍼스를 고름 · light',
  args: { value: 'SAMCHEOK', college, palette: 'light' },
};
export const CollegeMissing: Story = {
  name: '단과대를 고르지 않음',
  args: { value: 'SAMCHEOK', college: { ...college, error: 'missing' } },
};
export const Picked: Story = { name: '단과대까지 고름', args: picked };
export const Confirm: Story = {
  name: '정정할지 묻는 창',
  args: { ...picked, submit: { status: 'confirming' } },
};
export const ConfirmLight: Story = {
  name: '정정할지 묻는 창 · light',
  args: { ...picked, submit: { status: 'confirming' }, palette: 'light' },
};
export const Saving: Story = {
  name: '정정하는 중',
  args: { ...picked, submit: { status: 'saving' } },
};
export const Failed: Story = {
  name: '정정하지 못함',
  args: { ...picked, submit: { status: 'failed' } },
};
export const Saved: Story = {
  name: '정정함',
  args: {
    member: { status: 'ready', value: { current: '삼척캠퍼스', block: null } },
    submit: { status: 'saved' },
  },
};
export const NoChance: Story = {
  name: '기회 없음',
  args: {
    member: {
      status: 'ready',
      value: { current: '춘천캠퍼스', block: 'OPERATOR_GRANT_REQUIRED' },
    },
  },
};
export const SeasonLock: Story = {
  name: '시즌 등록 중',
  args: {
    member: {
      status: 'ready',
      value: { current: '춘천캠퍼스', block: 'CURRENT_SEASON_REGISTRATION_LOCK' },
    },
  },
};
