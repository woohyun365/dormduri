import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { SupportHomeScreen } from '../components/SupportHomeScreen';
import { faqs, inquiries, usualFaqs } from './fixtures';

// The help center home, open without a login and changing with it (Owner OUX-Q13), with its read states.
const meta = {
  title: 'Support/Page/Home',
  component: SupportHomeScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '고객센터 홈(`/support`). 로그인 없이 열리고 로그인에 맞게 바뀜. 자주 묻는 질문(분류와 펼침)이 먼저, 회원은 문의하기와 최근 문의 상태, 로그인하지 않은 사람은 FAQ 뒤 찾는 답이 없나요? 목록에서 로그인하고 문의하기와 메일로 문의하기(로그인할 수 없는 사람). 재동의를 마치지 않은 회원은 최근 문의 대신 메일로 문의하기만 봄.',
      },
    },
  },
  args: {
    viewer: { signedIn: true, unreadCount: 3 },
    reads: {
      faqs: { status: 'ready', value: faqs },
      inquiries: { status: 'ready', value: inquiries },
    },
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof SupportHomeScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Member: Story = { name: '회원' };
export const MemberNoInquiry: Story = {
  name: '회원 · 문의 없음',
  args: {
    reads: { faqs: { status: 'ready', value: faqs }, inquiries: { status: 'ready', value: [] } },
  },
};
export const MemberOwesReconsent: Story = {
  name: '회원 · 재동의 전',
  args: { reads: { faqs: { status: 'ready', value: faqs } } },
};
export const SignedOut: Story = {
  name: '로그인 안 함',
  args: {
    viewer: { signedIn: false, returnTo: '/support' },
    reads: { faqs: { status: 'ready', value: faqs } },
  },
};
export const NoFaq: Story = {
  name: '질문 없음',
  args: {
    reads: {
      faqs: { status: 'ready', value: [] },
      inquiries: { status: 'ready', value: inquiries },
    },
  },
};
export const UsualFaqs: Story = {
  name: '질문이 지금만큼',
  args: {
    reads: {
      faqs: { status: 'ready', value: usualFaqs },
      inquiries: { status: 'ready', value: inquiries },
    },
  },
};
export const Loading: Story = {
  name: '불러오는 중',
  args: { reads: { faqs: { status: 'loading' }, inquiries: { status: 'loading' } } },
};
export const Slow: Story = {
  name: '느린 연결',
  args: { reads: { faqs: { status: 'slow' }, inquiries: { status: 'slow' } } },
};
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { reads: { faqs: { status: 'unavailable' }, inquiries: { status: 'unavailable' } } },
};
export const SignedOutUnavailable: Story = {
  name: '로그인 안 함 · 못 불러옴',
  args: {
    viewer: { signedIn: false, returnTo: '/support' },
    reads: { faqs: { status: 'unavailable' } },
  },
};
