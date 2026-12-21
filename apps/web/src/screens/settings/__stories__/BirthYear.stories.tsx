import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { birthYearOptions } from '@/screens/ui/model/academicOptions';
import { CorrectionScreen } from '../components/CorrectionScreen';

// The correction of the birth year in the nickname change's frame.
const meta = {
  title: 'Settings/Page/BirthYear',
  component: CorrectionScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '출생연도 정정(`/me/profile/birth-year`). 지금 출생연도, 새 출생연도 선택 칸, 첫 시즌 등록 전까지라는 규칙, 정정하기. 정정하기는 한 번 더 묻는 창을 연 뒤에 저장하고, 직접 정정할 수 없으면 form 대신 이유를 둡니다.',
      },
    },
  },
  args: {
    field: 'birthYear',
    member: { status: 'ready', value: { current: '2005년', block: null } },
    options: birthYearOptions(2026).map((year) => ({ value: String(year), label: `${year}년` })),
    value: null,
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

const value = '2004';

export const Empty: Story = { name: '고르기 전' };
export const EmptyLight: Story = { name: '고르기 전 · light', args: { palette: 'light' } };
export const Picked: Story = { name: '고름', args: { value } };
export const Required: Story = { name: '고르지 않고 정정', args: { error: 'required' } };
export const Same: Story = { name: '지금과 같음', args: { value, error: 'same' } };
export const Confirm: Story = {
  name: '정정할지 묻는 창',
  args: { value, submit: { status: 'confirming' } },
};
export const ConfirmLight: Story = {
  name: '정정할지 묻는 창 · light',
  args: { value, submit: { status: 'confirming' }, palette: 'light' },
};
export const Saving: Story = { name: '정정하는 중', args: { value, submit: { status: 'saving' } } };
export const Failed: Story = {
  name: '정정하지 못함',
  args: { value, submit: { status: 'failed' } },
};
export const Saved: Story = {
  name: '정정함',
  args: {
    member: { status: 'ready', value: { current: '2004년', block: null } },
    submit: { status: 'saved' },
  },
};
export const SeasonLock: Story = {
  name: '시즌 등록 중',
  args: {
    member: {
      status: 'ready',
      value: { current: '2005년', block: 'CURRENT_SEASON_REGISTRATION_LOCK' },
    },
  },
};
export const Refused: Story = {
  name: '저장 거절(시즌 등록 이력)',
  args: { value, submit: { status: 'blocked', reason: 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION' } },
};
export const Loading: Story = { name: '불러오는 중', args: { member: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { member: { status: 'unavailable' } },
};
