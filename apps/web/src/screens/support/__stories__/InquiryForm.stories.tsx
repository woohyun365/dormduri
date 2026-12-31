import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import '@/styles/authFont';
import { InquiryDetailScreen } from '../components/InquiryDetailScreen';
import { InquiryFormScreen, type FilledInquiry } from '../components/InquiryFormScreen';
import { appealAbout, type InquiryAddress } from '../model/inquiryAddress';
import type { InquiryValues } from '../model/inquiryForm';
import { appealCategoryLabels, inquiryFormCopy, supportCategoryLabels } from '../model/supportCopy';
import { olderInquiry, openInquiry } from './fixtures';

const plain: InquiryAddress = { category: null, appeal: null, related: null, faq: null };
const measureAppeal: InquiryAddress = { ...plain, category: 'APPEAL', related: 'e3' };
const reportAppeal: InquiryAddress = {
  ...plain,
  category: 'APPEAL',
  appeal: 'REPORT_RESULT',
  related: 'r3',
};

// Writing an inquiry and an appeal (the same form opened with the record in its address), its checks before sending,
// the ways a send fails, and the flow from the form to the sent inquiry. Both pick their kind from words side by side.
const meta = {
  title: 'Support/Page/InquiryForm',
  component: InquiryFormScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '문의 작성(`/support/inquiries/new`)과 이의 신청(`?category=APPEAL&related=`). 분류 → 제목(50자) → 내용(1,000자, 이의 신청은 2,000자) → 메일로도 알림, 보내기 단추는 작성 한도 동안에만 꺼지고, 빠진 칸이 있으면 누를 때 이유와 초점. 분류와 이의 종류는 나란한 낱말에서 하나를 고름. 이의 신청은 무엇에 대한 이의인지 위에 두고 이의 종류를 물음(대상과 종류가 다 정해진 주소면 그 종류 하나만). 보내지 못하면 적은 내용은 그대로이고 이유가 단추 바로 위에 서서 초점을 받음(휴대전화에서는 화면 아래 단추와 함께 뜸).',
      },
    },
  },
  args: {
    address: plain,
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof InquiryFormScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const filled: Partial<InquiryValues> = {
  category: 'SEASON',
  subject: '시즌 신청서를 다시 고칠 수 있나요?',
  body: '신청서를 낸 뒤에 생활 습관 답을 잘못 고른 걸 알았어요. 다시 고칠 수 있나요?',
};

/** Presses the word of a kind, as a member does, and sees it picked. */
async function pick(canvasElement: HTMLElement, group: string, kind: string) {
  const kinds = within(within(canvasElement).getByRole('radiogroup', { name: group }));
  await userEvent.click(kinds.getByText(kind));
  await expect(kinds.getByRole('radio', { name: kind })).toBeChecked();
}

export const Blank: Story = { name: '빈 form' };
export const Picked: Story = {
  name: '분류를 고름',
  play: async ({ canvasElement }) =>
    pick(canvasElement, inquiryFormCopy.category, supportCategoryLabels.MATCHING),
};
export const FromKind: Story = {
  name: 'FAQ 분류에서 옴',
  args: { address: { ...plain, category: 'MATCHING', faq: 'f2' } },
};
export const PrivacyRequest: Story = {
  name: '내 정보 열람·정정 요청에서 옴',
  args: { address: { ...plain, category: 'PRIVACY_REQUEST' } },
};
export const Missing: Story = {
  name: '빠진 칸',
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: '문의 보내기' }));
  },
};
export const Filled: Story = { name: '채운 form', args: { initial: filled } };
/** Carried over from a closed inquiry of before the limit became 50: the subject stays whole until it is shortened. */
export const OlderSubject: Story = {
  name: '새 문의로 이어 쓰기 · 옛 긴 제목',
  args: { initial: { ...filled, subject: olderInquiry.subject } },
};
export const Sending: Story = {
  name: '보내는 중',
  args: { initial: filled, submit: { status: 'pending' } },
};
export const Limited: Story = {
  name: '작성 한도',
  args: {
    initial: filled,
    submit: { status: 'limited', until: '12월 21일 오후 9:10', held: true },
  },
};
export const Refused: Story = {
  name: '받지 않음',
  args: { initial: filled, submit: { status: 'failed' } },
};
export const Failed: Story = {
  name: '연결 끊김',
  args: { initial: filled, submit: { status: 'network' } },
};
export const Appeal: Story = { name: '이의 신청 · 조치', args: { address: measureAppeal } };
export const ReportAppeal: Story = {
  name: '이의 신청 · 신고 처리 결과',
  args: { address: reportAppeal },
};
export const AppealPicked: Story = {
  name: '이의 신청 · 종류를 고름',
  args: { address: measureAppeal },
  play: async ({ canvasElement }) =>
    pick(canvasElement, inquiryFormCopy.appealCategory, appealCategoryLabels.SANCTION),
};
export const AppealMissing: Story = {
  name: '이의 신청 · 빠진 칸',
  args: { address: measureAppeal },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: '이의 신청 보내기' }));
  },
};
export const AppealRecordGone: Story = {
  name: '이의 신청 · 대상 없음',
  args: {
    address: measureAppeal,
    initial: { ...filled, category: 'APPEAL', appealCategory: 'SANCTION' },
    submit: { status: 'relatedMissing' },
  },
};

// The measure was appealed already, and that appeal could not be read to open it.
export const AppealAlreadyWritten: Story = {
  name: '이의 신청 · 이미 신청함',
  args: {
    address: { ...measureAppeal, appeal: 'SANCTION' },
    initial: { ...filled, category: 'APPEAL', appealCategory: 'SANCTION' },
    submit: { status: 'alreadyAppealed' },
  },
};
export const AppealTakesNone: Story = {
  name: '이의 신청 · 이의로 변경된 조치',
  args: {
    address: { ...measureAppeal, appeal: 'SANCTION' },
    initial: { ...filled, category: 'APPEAL', appealCategory: 'SANCTION' },
    submit: { status: 'appealFinal' },
  },
};
// A suspended or banned member writes an appeal or a privacy request, in the restricted page's frame.
const restricted = { logout: 'idle', onLogout: fn() } as const;
export const RestrictedAppeal: Story = {
  name: '정지된 회원 · 이의 신청',
  args: { address: { ...measureAppeal, appeal: 'SANCTION' }, restricted, palette: 'light' },
};
export const RestrictedPrivacyRequest: Story = {
  name: '정지된 회원 · 개인정보 요청',
  args: { address: { ...plain, category: 'PRIVACY_REQUEST' }, restricted, palette: 'light' },
};

// The form, then the inquiry it made: the route sends the member to the new inquiry, with what comes next on top.
function WriteFlowDemo(args: Parameters<typeof InquiryFormScreen>[0]) {
  const [sent, setSent] = useState<FilledInquiry | null>(null);
  const [pending, setPending] = useState(false);
  if (sent) {
    return (
      <InquiryDetailScreen
        unreadCount={args.unreadCount}
        palette={args.palette}
        justSent
        inquiry={{
          status: 'ready',
          value: {
            ...openInquiry,
            category: sent.category,
            appealCategory: sent.appealCategory,
            subject: sent.subject,
            emailReplyConsent: sent.emailReplyConsent,
            appealOf: appealAbout(args.address),
            messages: [{ id: 'm1', sender: 'USER', at: '방금', body: sent.body }],
          },
        }}
      />
    );
  }
  return (
    <InquiryFormScreen
      {...args}
      submit={{ status: pending ? 'pending' : 'idle' }}
      onSubmit={(values) => {
        setPending(true);
        setTimeout(() => setSent(values), 900);
      }}
    />
  );
}

export const WriteFlow: Story = {
  name: '흐름 · 문의 보내기',
  render: (args) => <WriteFlowDemo {...args} />,
};
export const AppealFlow: Story = {
  name: '흐름 · 신고 결과 이의 신청 보내기',
  args: { address: reportAppeal },
  render: (args) => <WriteFlowDemo {...args} />,
};
