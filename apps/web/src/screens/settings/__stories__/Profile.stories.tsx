import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { ProfileScreen } from '../components/ProfileScreen';
import type { ProfileAccount } from '../model/profileRows';

// The member's own profile (Owner 2026-12-16), the account-level values and where the season
// profile lives.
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
          '내 프로필(`/me/profile`). 이름과 값의 줄로 표시 이름(닉네임, 변경 page로)과 학교·기본 정보(단과대·출생연도는 정책이 허용할 때 정정 page로)를 둡니다. 캠퍼스와 성별은 고객센터로 문의한다는 한 줄이 아래에 있습니다.',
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
export const Loading: Story = { name: '불러오는 중', args: { account: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { account: { status: 'unavailable' } },
};
