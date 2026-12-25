import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { FaqScreen } from '../components/FaqScreen';
import { faqs, usualFaqs } from './fixtures';

// The FAQ page by kind, open without a login (Owner OUX-Q13), and a question's own address (Owner OUX-Q28).
const meta = {
  title: 'Support/Page/Faq',
  component: FaqScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '자주 묻는 질문(`/support/faq?category=`). 분류 link(보는 분류 표시), 그 자리에서 펼치는 질문, 끝에 찾는 답이 없나요? 목록의 문의하기(로그인 안 했으면 로그인하고 문의하기와 메일로 문의하기). 질문 주소(`/support/faq/[id]`)는 그 질문의 분류 화면을 열고 그 질문을 펼쳐 보여 줌, 없는 질문이면 목록 위에 안내.',
      },
    },
  },
  args: {
    viewer: { signedIn: true, unreadCount: 3 },
    category: null,
    faqs: { status: 'ready', value: faqs },
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof FaqScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const All: Story = { name: '전체' };
export const OneKind: Story = { name: '분류 하나', args: { category: 'SEASON' } };
export const EmptyKind: Story = { name: '빈 분류', args: { category: 'BUG' } };
export const SignedOut: Story = {
  name: '로그인 안 함',
  args: { viewer: { signedIn: false, returnTo: '/support/faq' } },
};
export const Usual: Story = {
  name: '질문이 지금만큼',
  args: { faqs: { status: 'ready', value: usualFaqs } },
};
export const Loading: Story = { name: '불러오는 중', args: { faqs: { status: 'loading' } } };
export const Slow: Story = { name: '느린 연결', args: { faqs: { status: 'slow' } } };
export const Unavailable: Story = { name: '못 불러옴', args: { faqs: { status: 'unavailable' } } };
export const QuestionAddress: Story = { name: '질문 주소로 열림', args: { openId: 'f4' } };
export const QuestionGone: Story = { name: '없는 질문 주소', args: { openId: 'f9' } };
