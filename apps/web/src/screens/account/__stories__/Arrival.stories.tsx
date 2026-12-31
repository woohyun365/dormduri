import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import '@/styles/authFont';
import { ArrivalScreen } from '../components/ArrivalScreen';

// Where a member lands after logging in until the Main screens open (/account): the service bar with its icon links and
// under it the move-in picture, large, with the words beside or under it and the newest notices (Owner 2026-12-28). Dark is the default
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
          '로그인 뒤 도착 화면(`/account`). 알림·고객센터·내 정보·설정 아이콘이 있는 상단 막대 아래 입주 날 새벽 그림을 크게 두고, 1024px부터 그 옆에, 좁으면 그 아래에 서비스 준비 중 안내를, 이어서 최근 공지 세 줄을 둡니다. 계정 화면과 로그아웃은 설정에 있습니다. 공개 문서에 예고된 판이 있으면 상단 막대 위에 랜딩과 같은 개정 예고 띠를 둡니다. 그림은 두 판 모두 어둡고 화면과 상단 막대는 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: {
    palette: 'dark',
    notices: [
      { id: 'season', title: '시즌 등록 기간을 안내합니다', publishedAt: '12월 24일' },
      { id: 'maintenance', title: '연말 점검 시간을 안내합니다', publishedAt: '12월 20일' },
      { id: 'terms', title: '이용약관이 바뀝니다', publishedAt: '12월 12일' },
    ],
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ArrivalScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
// The bell with the number of unread notifications.
export const Unread: Story = { name: '안 읽은 알림', args: { unreadCount: 3 } };
export const UnreadLight: Story = {
  name: '안 읽은 알림 · light',
  args: { unreadCount: 3, palette: 'light' },
};
// None to show, or they could not be read: the way to the notices stays.
export const NoNotices: Story = { name: '공지 없음', args: { notices: [] } };
export const NoticesReading: Story = { name: '공지 읽는 중', args: { notices: null } };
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
// The revision line over the bar, as on the landing.
export const RevisionNotice: Story = { name: '개정 예고', args: { revisionNotices: notices } };
export const RevisionNoticeLight: Story = {
  name: '개정 예고 · light',
  args: { revisionNotices: notices, palette: 'light' },
};
