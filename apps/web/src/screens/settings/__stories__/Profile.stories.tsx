import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, screen, userEvent } from 'storybook/test';
import '@/styles/authFont';
import { ProfileScreen } from '../components/ProfileScreen';
import type { ProfileAccount } from '../model/profileRows';

// The member's own profile (Owner 2026-12-16): the account-level values as rows of a name and its value.
const account: ProfileAccount = {
  nickname: '새벽의룸메',
  nicknameLock: { kind: 'open' },
  campus: '춘천',
  gender: '여성',
  college: 'IT대',
  birthYear: 2005,
  collegeBlock: null,
  birthYearBlock: null,
};

const meta = {
  title: 'Settings/Page/Profile',
  component: ProfileScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '내 프로필(`/me/profile`). 이름과 값의 줄로 표시 이름(닉네임, 변경 page로)과 학교 정보를 둡니다. 지금 바꿀 수 있는 줄은 화살표가 있어 바꾸는 page를 열고, 바꿀 수 없는 줄은 자물쇠가 있어 누르면 이유를 말풍선으로 보입니다.',
      },
    },
  },
  args: {
    account: { status: 'ready', value: account },
    unreadCount: 3,
    onRetry: fn(),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof ProfileScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = { name: '정정 가능' };
export const OpenLight: Story = { name: '정정 가능 · light', args: { palette: 'light' } };
export const Registered: Story = {
  name: '시즌 등록 중',
  args: {
    account: {
      status: 'ready',
      value: {
        ...account,
        nicknameLock: { kind: 'season' },
        collegeBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
        birthYearBlock: 'CURRENT_SEASON_REGISTRATION_LOCK',
      },
    },
  },
};
export const AfterRegistration: Story = {
  name: '등록 뒤·정정 다 씀',
  args: {
    account: {
      status: 'ready',
      value: {
        ...account,
        nicknameLock: { kind: 'cooldown', until: '2027-01-14' },
        collegeBlock: 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
        birthYearBlock: 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
      },
    },
  },
};
export const Chance: Story = {
  name: '운영자가 정정 기회를 엶',
  args: {
    account: { status: 'ready', value: { ...account, campusBlock: null, genderBlock: null } },
  },
};
export const ChanceLight: Story = {
  name: '운영자가 정정 기회를 엶 · light',
  args: { ...Chance.args, palette: 'light' },
};
const pressRow = (name: RegExp) => async () => {
  const row = await screen.findByRole('button', { name });
  await userEvent.click(row);
  await expect(row).toHaveAttribute('aria-expanded', 'true');
};
export const Reason: Story = {
  ...AfterRegistration,
  name: '막힌 이유 연 모습',
  play: pressRow(/단과대/),
};
export const ReasonLight: Story = {
  name: '막힌 이유 연 모습 · light',
  args: { ...AfterRegistration.args, palette: 'light' },
  play: pressRow(/단과대/),
};
export const AskReason: Story = {
  name: '캠퍼스를 문의로 안내',
  play: pressRow(/캠퍼스/),
};
export const NoCycle: Story = {
  name: '정정할 학년도 없음',
  args: {
    account: {
      status: 'ready',
      value: { ...account, collegeBlock: 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE' },
    },
  },
  play: pressRow(/단과대/),
};
export const Loading: Story = { name: '불러오는 중', args: { account: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { account: { status: 'unavailable' } },
};
