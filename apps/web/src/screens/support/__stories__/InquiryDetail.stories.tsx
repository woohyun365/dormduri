import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import {
  InquiryDetailScreen,
  type MailOff,
  type ReplySubmit,
} from '../components/InquiryDetailScreen';
import type { InquiryDetail } from '../model/supportRows';
import {
  closedInquiry,
  inquiries,
  measureAppealInquiry,
  openInquiry,
  reportAppealInquiry,
  resolvedInquiry,
  waitingInquiry,
} from './fixtures';

// One inquiry in each state, one that cannot be shown, answering it, and turning the mailed answers off. From 2xl
// (1536px) the member's inquiries stand beside it (Owner OUX-Q16).
const meta = {
  title: 'Support/Page/InquiryDetail',
  component: InquiryDetailScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '문의 상세(`/support/inquiries/[id]`). 위에 상태·분류·접수일, 주고받은 내용(내 글은 브랜드 옅은 색), 열린 문의는 답글 칸, 확인 필요는 답글 칸 위에 안내, 닫힌 문의는 새 문의로. 이의 신청은 주고받은 내용 위에 무엇에 대한 이의인지 서고, 방금 보낸 이의 신청은 7일 안에 결과를 알린다는 안내. 메일로도 받는 문의는 끄기 단추가 있고 끄면 다시 켤 수 없음. 볼 수 없는 문의는 남의 것인지 말하지 않고 찾을 수 없음. 2xl(1536px)부터 왼쪽에 내 문의 목록(지금 보는 문의 표시)이 함께 보임.',
      },
    },
  },
  args: {
    inquiry: { status: 'ready', value: waitingInquiry },
    list: { status: 'ready', value: { rows: inquiries, hasMore: true } },
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof InquiryDetailScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const mailed: InquiryDetail = { ...waitingInquiry, emailReplyConsent: true };

export const WaitingUser: Story = { name: '확인 필요' };
export const Open: Story = {
  name: '접수됨 · 방금 보냄',
  args: { inquiry: { status: 'ready', value: openInquiry }, justSent: true },
};
export const Resolved: Story = {
  name: '답변 완료',
  args: { inquiry: { status: 'ready', value: resolvedInquiry } },
};
export const Closed: Story = {
  name: '닫힘',
  args: { inquiry: { status: 'ready', value: closedInquiry } },
};
export const ClosedUnderReply: Story = {
  name: '닫힘 · 보내지 못한 답글',
  args: {
    inquiry: { status: 'ready', value: closedInquiry },
    unsentReply: '알려 주신 대로 다시 해 봤는데 같은 화면이 나와요.\n어제 저녁부터 그랬어요.',
  },
};
export const Replying: Story = { name: '답글 보내는 중', args: { reply: 'pending' } };
export const ReplyFailed: Story = { name: '답글 못 보냄', args: { reply: 'failed' } };
export const Mailed: Story = {
  name: '메일로도 알림',
  args: { inquiry: { status: 'ready', value: mailed } },
};
export const ClosedMailed: Story = {
  name: '닫힘 · 메일로도 알림',
  args: { inquiry: { status: 'ready', value: { ...mailed, status: 'CLOSED' } } },
};
export const MailTurningOff: Story = {
  name: '메일 알림 끄는 중',
  args: { inquiry: { status: 'ready', value: mailed }, mail: 'pending' },
};
export const MailOffFailed: Story = {
  name: '메일 알림 끄지 못함',
  args: { inquiry: { status: 'ready', value: mailed }, mail: 'failed' },
};
export const MailOffDone: Story = { name: '메일 알림 끔', args: { mail: 'done' } };
export const Missing: Story = { name: '찾을 수 없음', args: { inquiry: { status: 'missing' } } };
export const Loading: Story = { name: '불러오는 중', args: { inquiry: { status: 'loading' } } };
export const Slow: Story = { name: '느린 연결', args: { inquiry: { status: 'slow' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { inquiry: { status: 'unavailable' }, list: { status: 'unavailable' } },
};
export const MeasureAppeal: Story = {
  name: '이의 신청 · 조치',
  args: { inquiry: { status: 'ready', value: measureAppealInquiry } },
};
export const ReportAppealSent: Story = {
  name: '이의 신청 · 신고 처리 결과 · 방금 보냄',
  args: { inquiry: { status: 'ready', value: reportAppealInquiry }, justSent: true },
};

function AnswerFlowDemo(args: Parameters<typeof InquiryDetailScreen>[0]) {
  const [value, setValue] = useState<InquiryDetail>(mailed);
  const [reply, setReply] = useState<ReplySubmit>('idle');
  const [mail, setMail] = useState<MailOff>('idle');
  return (
    <InquiryDetailScreen
      {...args}
      inquiry={{ status: 'ready', value }}
      reply={reply}
      mail={mail}
      onReply={(body) => {
        setReply('pending');
        setTimeout(() => {
          setValue((current) => ({
            ...current,
            status: 'WAITING_OPERATOR',
            messages: [...current.messages, { id: 'm3', sender: 'USER', at: '방금', body }],
          }));
          setReply('idle');
        }, 900);
      }}
      onMailOff={() => {
        setMail('pending');
        setTimeout(() => {
          setValue((current) => ({ ...current, emailReplyConsent: false }));
          setMail('done');
        }, 900);
      }}
    />
  );
}

export const AnswerFlow: Story = {
  name: '흐름 · 답글 보내기와 메일 알림 끄기',
  render: (args) => <AnswerFlowDemo {...args} />,
};
