import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { ArrivalScreen } from '../components/ArrivalScreen';

// Where a member lands after logging in until the Main screens open (/account): the account bar and
// under it the picture card, the move-in picture framed over the words (Owner 2026-12-12). Dark is the default
// palette (Owner 2026-12-09); the product page follows the OS color setting (auto).
const meta = {
  title: 'Account/Page/Arrival',
  component: ArrivalScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '로그인 뒤 도착 화면(`/account`). 골격 K의 상단 막대 아래 그림 카드에 입주 날 새벽 그림을 액자로 두고, 그 아래 Main이 열릴 때까지 서비스 준비 중 안내, 계정 화면 link 셋(탈퇴하기는 빨간 글자), 로그아웃을 둡니다. 공개 문서에 예고된 판이 있으면 상단 막대 위에 랜딩과 같은 개정 예고 띠를 둡니다. 로그아웃이 서비스에 닿지 못하면 알림과 함께 단추를 다시 둡니다. 그림 액자는 두 판 모두 어둡고 카드와 상단 막대는 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: { logout: 'idle', onLogout: fn(), palette: 'dark' },
  argTypes: {
    logout: { control: 'radio', options: ['idle', 'pending', 'failed'] },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ArrivalScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const LoggingOut: Story = { name: '로그아웃 중', args: { logout: 'pending' } };
export const LogoutFailed: Story = { name: '로그아웃 실패', args: { logout: 'failed' } };
export const LogoutFailedLight: Story = {
  name: '로그아웃 실패 · light',
  args: { logout: 'failed', palette: 'light' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };

const notices: LegalRevisionNotice[] = [
  {
    kind: LegalDocumentKind.PRIVACY_POLICY,
    versionKey: '2027-01-15',
    status: 'scheduled',
    appliesFrom: '2027-01-15',
    appliesUntil: null,
    changeSummary: '변경 요약',
    consentRequired: false,
  },
  {
    kind: LegalDocumentKind.TERMS_OF_SERVICE,
    versionKey: '2027-01-15',
    status: 'scheduled',
    appliesFrom: '2027-01-15',
    appliesUntil: null,
    changeSummary: '변경 요약',
    consentRequired: true,
  },
];
// The revision line over the account bar, as on the landing.
export const RevisionNotice: Story = { name: '개정 예고', args: { revisionNotices: notices } };
export const RevisionNoticeLight: Story = {
  name: '개정 예고 · light',
  args: { revisionNotices: notices, palette: 'light' },
};

// The screen once the activity, settings and member pages are open: the bar's four icons and the notices row. The
// route draws the stories above until then.
export const Activity: Story = {
  name: '운영 진입점',
  args: { activity: { unreadCount: 3 } },
};
export const ActivityLight: Story = {
  name: '운영 진입점 · light',
  args: { activity: { unreadCount: 3 }, palette: 'light' },
};
