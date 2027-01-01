import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import '@/styles/authFont';
import { reportPath } from '@/screens/ui/model/servicePaths';
import { ReportDetailScreen } from '../components/ReportDetailScreen';
import type { ReportDetail } from '../model/safetyRows';
import {
  reportActionTaken,
  reportAppealed,
  reportBare,
  reportNoAction,
  reportPassedOver,
  reportReceived,
  reportReviewing,
  reportWithdrawn,
} from './fixtures';
import { RecordInPage, type RecordPageProps } from './RecordInPage';

type Props = RecordPageProps & Pick<ComponentProps<typeof ReportDetailScreen>, 'report'>;
function ReportDetailScreenInPage({ report, ...page }: Props) {
  return (
    <RecordInPage
      path={reportPath(report.status === 'ready' ? report.value.id : 'unread')}
      {...page}
    >
      <ReportDetailScreen report={report} />
    </RecordInPage>
  );
}

// One report the member made in each stage and result (Owner OUX-Q25), the appeal against a
// result written or not, a report without words, a reported member who withdrew, one that cannot be shown, and the read states.
const meta = {
  title: 'Safety/Page/ReportDetail',
  component: ReportDetailScreenInPage,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '신고 상세(`/account/records/reports/[id]`). 위에 처리 단계(접수됨 → 검토 중 → 처리 완료, 단계마다 날짜, 지금 단계 표시), 처리 완료면 큰 범위의 결과만(상대 조치의 종류·기간은 말하지 않음)과 이의 신청 줄(안 했으면 이의 신청하기, 했으면 보낸 이의 신청과 상태), 아래 내가 보낸 신고(신고한 것·사유·내 설명·함께 한 차단·시즌). 검토 단계를 거치지 않은 신고는 그 단계를 그리지 않음. 볼 수 없는 신고는 찾을 수 없음. 1024px부터 왼쪽에 기록 목록(지금 보는 기록 표시)이 함께 서고 따로 움직임.',
      },
    },
  },
  args: {
    report: { status: 'ready', value: reportReceived },
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ReportDetailScreenInPage>;
export default meta;

type Story = StoryObj<typeof meta>;

const ready = (value: ReportDetail) => ({ status: 'ready', value }) as const;

export const Received: Story = { name: '접수됨' };
export const Reviewing: Story = { name: '검토 중', args: { report: ready(reportReviewing) } };
export const ActionTaken: Story = {
  name: '처리 완료 · 조치함',
  args: { report: ready(reportActionTaken) },
};
export const NoAction: Story = {
  name: '처리 완료 · 조치 없음',
  args: { report: ready(reportNoAction) },
};
export const PassedOver: Story = {
  name: '처리 완료 · 검토 단계 없음',
  args: { report: ready(reportPassedOver) },
};
export const Appealed: Story = { name: '이의 신청함', args: { report: ready(reportAppealed) } };
export const Bare: Story = {
  name: '설명 없음 · 차단 못 함',
  args: { report: ready(reportBare) },
};
export const Withdrawn: Story = {
  name: '탈퇴한 상대',
  args: { report: ready(reportWithdrawn) },
};
export const Missing: Story = { name: '찾을 수 없음', args: { report: { status: 'missing' } } };
export const Loading: Story = { name: '불러오는 중', args: { report: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { report: { status: 'unavailable' } },
};
