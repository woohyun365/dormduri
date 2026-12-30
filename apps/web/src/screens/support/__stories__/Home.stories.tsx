import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn, userEvent } from 'storybook/test';
import '@/styles/authFont';
import { SupportHomeScreen } from '../components/SupportHomeScreen';
import { faqCopy } from '../model/supportCopy';
import { faqs, usualFaqs } from './fixtures';

// The help center, open without a login and changing with it (Owner OUX-Q13), by topic, by the address of one question
// (Owner OUX-Q28), while something is looked for, and in its read states.
const meta = {
  title: 'Support/Page/Home',
  component: SupportHomeScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '고객센터(`/support`, `/support/faq?category=`, `/support/faq/[id]`). 로그인 없이 열리고 로그인에 맞게 바뀜. 위에 질문 찾기, 넓은 화면(lg부터)은 왼쪽에 질문 주제, 좁은 화면은 주제를 고르는 큰 낱말 하나, 질문은 그 자리에서 펼침. 찾는 동안은 주제와 상관없이 모든 질문에서 찾음. 맨 아래 찾는 답이 없나요?와 문의하기(휴대전화는 화면 아래에 붙음), 로그인하지 않은 사람은 로그인하고 문의하기와 메일로 문의하기, 재동의를 마치지 않은 회원은 문의하기와 메일로 문의하기, 정지된 회원은 없음. 질문 주소는 그 질문의 주제에서 그 질문을 펼쳐 보여 줌, 없는 질문이면 목록 위에 안내.',
      },
    },
  },
  args: {
    viewer: { signedIn: true, unreadCount: 3 },
    faqs: { status: 'ready', value: faqs },
    onTopic: fn(),
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof SupportHomeScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const signedOut = { signedIn: false, returnTo: '/support' } as const;

export const Member: Story = { name: '회원' };
export const MemberOwesReconsent: Story = {
  name: '회원 · 재동의 전',
  args: { owesReconsent: true },
};
export const SignedOut: Story = { name: '로그인 안 함', args: { viewer: signedOut } };
export const Restricted: Story = {
  name: '정지된 회원',
  args: {
    viewer: {
      signedIn: true,
      unreadCount: 0,
      restricted: { logout: 'idle', onLogout: fn() },
    },
    palette: 'light',
  },
};
export const OneTopic: Story = { name: '주제 하나', args: { category: 'SEASON' } };
export const EmptyTopic: Story = { name: '빈 주제', args: { category: 'BUG' } };
export const QuestionAddress: Story = { name: '질문 주소로 열림', args: { openId: 'f4' } };
export const QuestionGone: Story = { name: '없는 질문 주소', args: { openId: 'f9' } };
export const Found: Story = {
  name: '질문 찾기',
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: faqCopy.search }), '시즌');
  },
};
export const NothingFound: Story = {
  name: '질문 찾기 · 없음',
  play: async ({ canvas }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: faqCopy.search }), '기숙사 식당');
  },
};
export const NoFaq: Story = {
  name: '질문 없음',
  args: { faqs: { status: 'ready', value: [] } },
};
export const UsualFaqs: Story = {
  name: '질문이 지금만큼',
  args: { faqs: { status: 'ready', value: usualFaqs } },
};
export const Loading: Story = { name: '불러오는 중', args: { faqs: { status: 'loading' } } };
export const Unavailable: Story = { name: '못 불러옴', args: { faqs: { status: 'unavailable' } } };
export const SignedOutUnavailable: Story = {
  name: '로그인 안 함 · 못 불러옴',
  args: { viewer: signedOut, faqs: { status: 'unavailable' } },
};
