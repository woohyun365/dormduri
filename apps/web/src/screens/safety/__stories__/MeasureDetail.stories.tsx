import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ComponentProps } from 'react';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { measurePath } from '@/screens/ui/model/servicePaths';
import { MeasureDetailScreen } from '../components/MeasureDetailScreen';
import type { MeasureDetail } from '../model/safetyRows';
import {
  measureActive,
  measureAppealed,
  measureEnded,
  measureHidden,
  measureNickname,
  measureNicknameRestored,
  measureReplaced,
  measureRestored,
  measureRevoked,
} from './fixtures';
import { RecordInPage, type RecordPageProps } from './RecordInPage';

type Props = RecordPageProps & Pick<ComponentProps<typeof MeasureDetailScreen>, 'measure'>;
function MeasureDetailScreenInPage({ measure, ...page }: Props) {
  return (
    <RecordInPage
      path={measurePath(measure.status === 'ready' ? measure.value.id : 'unread')}
      {...page}
    >
      <MeasureDetailScreen measure={measure} restricted={page.restricted !== undefined} />
    </RecordInPage>
  );
}

// One measure on the member in force or ended (Owner OUX-Q27), its appeal written or not, one
// that cannot be shown, and the read states.
const meta = {
  title: 'Safety/Page/MeasureDetail',
  component: MeasureDetailScreenInPage,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '조치 상세(`/account/records/measures/[id]`). 위에 진행 중·끝남과 기간, 조치 내용(사유·범위·기간·시즌·근거 정책 요약), 이의 신청 줄(안 했으면 이의 신청하기, 했으면 보낸 이의 신청과 상태). 신고한 사람·신고 원문·산정 방식은 보이지 않음. 이의 신청은 그 조치와 종류를 고정한 문의 작성으로 감. 볼 수 없는 조치는 찾을 수 없음. 1024px부터 왼쪽에 기록 목록(지금 보는 기록 표시)이 함께 서고 따로 움직임. 정지된 회원에게는 목록이 없음.',
      },
    },
  },
  args: {
    measure: { status: 'ready', value: measureActive },
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof MeasureDetailScreenInPage>;
export default meta;

type Story = StoryObj<typeof meta>;

const ready = (value: MeasureDetail) => ({ status: 'ready', value }) as const;

export const Active: Story = { name: '진행 중 · 이의 전' };
export const Appealed: Story = { name: '이의 신청함', args: { measure: ready(measureAppealed) } };
export const Ended: Story = { name: '끝난 경고', args: { measure: ready(measureEnded) } };
export const Hidden: Story = { name: '글 가림', args: { measure: ready(measureHidden) } };
export const Nickname: Story = { name: '닉네임 변경', args: { measure: ready(measureNickname) } };
export const NicknameRestored: Story = {
  name: '닉네임 변경 취소됨',
  args: { measure: ready(measureNicknameRestored) },
};
export const Revoked: Story = { name: '취소됨', args: { measure: ready(measureRevoked) } };
export const Replaced: Story = { name: '바뀜', args: { measure: ready(measureReplaced) } };
export const Restored: Story = {
  name: '가린 글 되돌림',
  args: { measure: ready(measureRestored) },
};
const decided = (outcome: 'UPHELD' | 'REVOKED' | 'CHANGED') =>
  ({ inquiryId: 'q8', status: 'CLOSED', sentAt: '12월 11일', decision: outcome }) as const;
export const AppealUpheld: Story = {
  name: '이의 결과 · 유지',
  args: { measure: ready({ ...measureActive, appeal: decided('UPHELD') }) },
};
export const AppealRevoked: Story = {
  name: '이의 결과 · 취소',
  args: { measure: ready({ ...measureRevoked, appeal: decided('REVOKED') }) },
};
export const AppealChanged: Story = {
  name: '이의 결과 · 변경',
  args: { measure: ready({ ...measureReplaced, appeal: decided('CHANGED') }) },
};
export const FromAppeal: Story = {
  name: '이의로 변경된 조치',
  args: { measure: ready({ ...measureActive, fromAppeal: true }) },
};
export const Missing: Story = { name: '찾을 수 없음', args: { measure: { status: 'missing' } } };
export const Loading: Story = { name: '불러오는 중', args: { measure: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { measure: { status: 'unavailable' } },
};
export const Restricted: Story = {
  name: '정지된 회원',
  args: { restricted: { logout: 'idle', onLogout: fn() }, palette: 'light' },
};
