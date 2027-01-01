import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import type { MailChange, ReplySubmit } from '../components/InquiryDetailScreen';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { drawAroundBox } from '@/screens/ui/form/drawAroundBox';
import { inquiryDetailCopy } from '../model/supportCopy';
import type { WithdrawalCancelState } from '../model/withdrawalCancel';
import type { InquiryAnnouncement, InquiryDetail } from '../model/supportRows';
import {
  grownInquiry,
  arrivedAnswer,
  closedInquiry,
  inquiries,
  measureAppealInquiry,
  longInquiry,
  longThread,
  olderInquiry,
  openInquiry,
  reportAppealInquiry,
  resolvedInquiry,
  waitingInquiry,
} from './fixtures';
import { InquiryInPage, type InquiryInPageProps } from './InquiryInPage';

// One inquiry in each state, one that cannot be shown, answering it, and turning the mailed answers on and off, in the page
// of the member's inquiries: from lg (1024px) they stand beside it (Owner 2027-01-01).
const meta = {
  title: 'Support/Page/InquiryDetail',
  component: InquiryInPage,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '문의 상세(`/support/inquiries/[id]`). 제목과 상태·분류·쓴 시각은 위에, 추가 문의 칸은 아래에 붙어 있고 그 사이의 대화 칸만 움직임. 낮은 창과 큰 글자에서는 화면째 움직임. 제목은 두 줄까지이고, 넘치면 대화 칸 맨 위에 모두 적음. 대화 칸에는 상자 없이 문의 내용, 답변(운영팀 답변의 수, 쓴 차례로 운영팀은 왼쪽·내 추가 문의는 오른쪽 말풍선. 하나도 없으면 없음), 열린 문의는 추가 문의 칸, 확인 필요는 그 칸 위에 안내, 닫힌 문의는 칸 자리를 잠그고 그 아래 새 문의로. 이의 신청은 문의 내용 위에 무엇에 대한 이의인지 서고(그 신고나 조치의 제목과 link, 읽지 못하면 이의 종류만), 방금 보낸 이의 신청은 7일 안에 결과를 알린다는 안내. 닫히지 않은 문의는 맨 아래 스위치로 답변을 메일로도 받을지 켜고 끔. 열린 탈퇴 요청은 그 아래에 철회 단추를 두고, 창에서 한 번 더 확인한 뒤 철회하며, 하지 못한 이유는 단추 바로 위에 둠(Owner 2026-12-31). 볼 수 없는 문의는 남의 것인지 말하지 않고 찾을 수 없음. 열어 둔 사이 온 답변은 그 자리에 붙고, 화면 밖이면 그 답변으로 가는 단추가 가장자리에 뜸. 쓰던 칸은 제자리. 1024px부터 왼쪽에 내 문의 목록(지금 보는 문의 표시)이 함께 서고 따로 움직임. 정지된 회원에게는 목록이 없음.',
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
} satisfies Meta<typeof InquiryInPage>;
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
export const GrownThread: Story = {
  name: '답변 완료 · 대화가 길게 쌓임',
  args: { inquiry: { status: 'ready', value: grownInquiry } },
};
export const OlderSubject: Story = {
  name: '옛 긴 제목 · 답변 없이 추가 문의만',
  args: { inquiry: { status: 'ready', value: olderInquiry } },
};
export const Closed: Story = {
  name: '닫힘',
  args: { inquiry: { status: 'ready', value: closedInquiry } },
};
export const LongMessages: Story = {
  name: '닫힘 · 긴 답변과 띄어쓰기 없는 글',
  args: { inquiry: { status: 'ready', value: longInquiry } },
};
export const ClosedUnderReply: Story = {
  name: '닫혀서 보내지 못한 추가 문의',
  args: {
    inquiry: { status: 'ready', value: closedInquiry },
    draft: '알려 주신 대로 다시 해 봤는데 같은 화면이 나와요.\n어제 저녁부터 그랬어요.',
    onCarryOn: fn(),
  },
};
const closedWithdrawal: InquiryDetail = {
  ...closedInquiry,
  category: 'PRIVACY_REQUEST',
  subject: '탈퇴 요청',
};
const unsentWithdrawal = {
  inquiry: { status: 'ready', value: closedWithdrawal },
  draft: '학교 메일을 곧 못 쓰게 돼요.\n이번 주 안에 처리해 주실 수 있나요?',
} as const;
export const WithdrawalClosedUnderReply: Story = {
  name: '정지된 회원 · 닫힌 탈퇴 요청에 보내지 못한 추가 문의',
  args: {
    ...unsentWithdrawal,
    withdrawal: { kind: 'request', path: servicePaths.withdrawalRequest },
    list: undefined,
    restricted: { logout: 'idle', onLogout: fn() },
    palette: 'light',
  },
};
export const WithdrawalClosedAfterRestriction: Story = {
  name: '정지가 끝난 회원 · 닫힌 탈퇴 요청에 보내지 못한 추가 문의',
  args: { ...unsentWithdrawal, withdrawal: { kind: 'delete', path: accountPaths.delete } },
};
const askedWithdrawal: InquiryDetail = {
  ...waitingInquiry,
  category: 'PRIVACY_REQUEST',
  subject: '탈퇴 요청',
  messages: [
    {
      id: 'm1',
      sender: 'USER',
      at: '12월 12일 오후 3:10',
      body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
    },
    {
      id: 'm2',
      sender: 'OPERATOR',
      at: '12월 13일 오전 9:42',
      body: '탈퇴 요청을 확인했습니다. 오늘 안에 처리를 시작하겠습니다.',
    },
  ],
};
const takingBack = (state: WithdrawalCancelState, palette: 'dark' | 'light' = 'light') =>
  ({
    inquiry: { status: 'ready', value: askedWithdrawal },
    withdrawal: { kind: 'request', path: servicePaths.withdrawalRequest },
    cancel: { state },
    list: undefined,
    restricted: { logout: 'idle', onLogout: fn() },
    palette,
  }) as const;
// The story keeps the window's state, as the controller would, until the request runs.
function TakingBackFlow(args: InquiryInPageProps) {
  const [state, setState] = useState<WithdrawalCancelState>('idle');
  return (
    <InquiryInPage
      {...args}
      cancel={{
        state,
        onAsk: () => setState('asking'),
        onDismiss: () => setState('idle'),
        onConfirm: () => setState('pending'),
      }}
    />
  );
}
export const WithdrawalOpen: Story = {
  name: '정지된 회원 · 열린 탈퇴 요청',
  args: takingBack('idle'),
  render: (args) => <TakingBackFlow {...args} />,
};
export const WithdrawalAsking: Story = {
  name: '탈퇴 요청 철회 · 확인 창',
  args: takingBack('asking'),
};
export const WithdrawalAskingDark: Story = {
  name: '탈퇴 요청 철회 · 확인 창 · dark',
  args: takingBack('asking', 'dark'),
};
export const WithdrawalExecuted: Story = {
  name: '탈퇴 요청 철회 · 이미 실행함',
  args: takingBack('executed'),
};
export const WithdrawalCancelFailed: Story = {
  name: '탈퇴 요청 철회 · 하지 못함',
  args: takingBack('failed'),
};
export const WithdrawalTakenBack: Story = {
  name: '철회한 탈퇴 요청',
  args: {
    ...takingBack('idle'),
    cancel: undefined,
    inquiry: {
      status: 'ready',
      value: {
        ...askedWithdrawal,
        status: 'CLOSED',
        messages: [
          ...askedWithdrawal.messages,
          { id: 'm3', sender: 'USER', at: '12월 13일 오전 11:20', body: '탈퇴 요청을 철회합니다.' },
        ],
      },
    },
  },
};
export const Replying: Story = { name: '추가 문의 보내는 중', args: { reply: 'pending' } };
export const ReplyFailed: Story = { name: '추가 문의 못 보냄', args: { reply: 'failed' } };
export const ReplyLimited: Story = {
  name: '추가 문의 한도',
  args: { reply: 'failed', replyLimit: { until: '12월 13일 오후 3:20', held: true } },
};
export const Mailed: Story = {
  name: '답변을 메일로도 받기 · 켜짐',
  args: { inquiry: { status: 'ready', value: mailed } },
};
export const MailSaving: Story = {
  name: '메일로도 받기 · 끄는 중',
  args: { inquiry: { status: 'ready', value: mailed }, mail: 'pending' },
};
export const MailFailed: Story = {
  name: '메일로도 받기 · 바꾸지 못함',
  args: { inquiry: { status: 'ready', value: mailed }, mail: 'failed' },
};

// The flow of an inquiry left open: the story keeps the state the controller would.
function OpenInquiryFlow(args: InquiryInPageProps) {
  const [inquiry, setInquiry] = useState(longThread);
  const [announcement, setAnnouncement] = useState<InquiryAnnouncement>();
  const answer = (status: InquiryDetail['status']) =>
    drawAroundBox(() => {
      const answerId = `new-${inquiry.messages.length}`;
      setInquiry({
        ...inquiry,
        status,
        messages: [
          ...inquiry.messages,
          { id: answerId, sender: 'OPERATOR', at: '방금', body: arrivedAnswer },
        ],
      });
      setAnnouncement((last) => ({
        id: inquiry.messages.length,
        text: inquiryDetailCopy.answered,
        answerIds: [...(last?.answerIds ?? []), answerId],
      }));
    });
  // The buttons stand for the operators, so a press leaves the focus where the member has it.
  return (
    <>
      <InquiryInPage
        {...args}
        inquiry={{ status: 'ready', value: inquiry }}
        announcement={announcement}
      />
      <div className="fixed right-2 bottom-2 z-70 flex flex-col items-end gap-2">
        {(
          [
            ['답변이 옴', 'WAITING_USER'],
            ['답변하고 닫음', 'CLOSED'],
          ] as const
        ).map(([name, status]) => (
          <button
            key={status}
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => answer(status)}
            className="rounded-full border border-stroke-subtle bg-layer-default px-3 py-1 text-label"
          >
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
export const AnsweredWhileOpen: Story = {
  name: '열어 둔 사이 답변이 옴',
  args: { onReply: fn(), onCarryOn: fn() },
  render: (args) => <OpenInquiryFlow {...args} />,
};
export const Missing: Story = { name: '찾을 수 없음', args: { inquiry: { status: 'missing' } } };
export const Loading: Story = { name: '불러오는 중', args: { inquiry: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { inquiry: { status: 'unavailable' }, list: { status: 'unavailable' } },
};
export const MeasureAppeal: Story = {
  name: '이의 신청 · 조치',
  args: {
    inquiry: { status: 'ready', value: measureAppealInquiry },
    appealed: { title: '룸메 찾기·매칭 제한', path: '/account/records/measures/e3' },
  },
};
export const AppealedRecordReading: Story = {
  name: '이의 신청 · 대상을 읽는 중',
  args: {
    inquiry: { status: 'ready', value: measureAppealInquiry },
    appealed: 'loading',
    palette: 'light',
  },
};
export const AppealedRecordUnread: Story = {
  name: '이의 신청 · 대상을 읽지 못함',
  args: { inquiry: { status: 'ready', value: measureAppealInquiry } },
};
const decided = (outcome: NonNullable<InquiryDetail['decision']>, body: string): InquiryDetail => ({
  ...measureAppealInquiry,
  status: 'CLOSED',
  decision: outcome,
  messages: [
    measureAppealInquiry.messages[0]!,
    { id: 'm9', sender: 'OPERATOR', at: '12월 13일 오후 2:10', body },
  ],
});
export const AppealUpheld: Story = {
  name: '이의 결과 · 유지',
  args: {
    inquiry: {
      status: 'ready',
      value: decided(
        'UPHELD',
        '보낸 기록을 다시 확인했어요. 같은 광고 문장을 여러 회원에게 보낸 기록이 있어서 조치를 유지해요.',
      ),
    },
    appealed: { title: '이용 정지', path: '/account/records/measures/e7' },
    list: undefined,
    restricted: { logout: 'idle', onLogout: fn() },
    palette: 'light',
  },
};
export const AppealRevoked: Story = {
  name: '이의 결과 · 취소',
  args: {
    inquiry: {
      status: 'ready',
      value: decided(
        'REVOKED',
        '연결이 끊긴 기록을 확인했어요. 광고로 볼 내용이 아니어서 조치를 취소했어요.',
      ),
    },
    appealed: { title: '룸메 찾기·매칭 제한', path: '/account/records/measures/e3' },
    palette: 'light',
  },
};
export const ReportAppealSent: Story = {
  name: '이의 신청 · 신고 처리 결과 · 방금 보냄',
  args: {
    inquiry: { status: 'ready', value: reportAppealInquiry },
    appealed: { title: '프로필 · 룸메 후보 프로필 신고', path: '/account/records/reports/r3' },
    justSent: true,
  },
};

// A suspended or banned member's appeal, in the restricted page's frame without the list beside it.
export const RestrictedAppealSent: Story = {
  name: '정지된 회원 · 이의 신청 방금 보냄',
  args: {
    inquiry: { status: 'ready', value: { ...measureAppealInquiry, status: 'OPEN' } },
    appealed: { title: '이용 정지', path: '/account/records/measures/e7' },
    list: undefined,
    justSent: true,
    restricted: { logout: 'idle', onLogout: fn() },
    palette: 'light',
  },
};

function AnswerFlowDemo(args: InquiryInPageProps) {
  const [value, setValue] = useState<InquiryDetail>(mailed);
  const [reply, setReply] = useState<ReplySubmit>('idle');
  const [mail, setMail] = useState<MailChange>('idle');
  return (
    <InquiryInPage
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
      onMailChange={(on) => {
        setMail('pending');
        setTimeout(() => {
          setValue((current) => ({ ...current, emailReplyConsent: on }));
          setMail('idle');
        }, 900);
      }}
    />
  );
}

export const AnswerFlow: Story = {
  name: '흐름 · 추가 문의 보내기와 메일 켜고 끄기',
  render: (args) => <AnswerFlowDemo {...args} />,
};
