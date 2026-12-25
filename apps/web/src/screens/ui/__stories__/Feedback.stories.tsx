import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Inbox } from 'lucide-react';
import { secondaryButton } from '../controls';
import { EmptyState, LoadStatus, StatusBadge } from '../feedback';
import { ListSkeleton } from '../list';
import { loadCopy } from '../model/loadCopy';
import { inAuthRoot } from './authRootDecorator';

const copy = loadCopy('문의를');

// The status pieces the activity pages share: a status word in a row, the empty list and a read in its three states.
function FeedbackStates() {
  return (
    <div className="flex max-w-reading flex-col gap-8">
      <div className="flex flex-wrap gap-2">
        <StatusBadge tone="neutral">접수</StatusBadge>
        <StatusBadge tone="brand">답변 중</StatusBadge>
        <StatusBadge tone="caution">추가 정보 필요</StatusBadge>
        <StatusBadge tone="positive">답변 완료</StatusBadge>
        <StatusBadge tone="danger">제재 중</StatusBadge>
      </div>
      <EmptyState
        icon={Inbox}
        title="아직 보낸 문의가 없어요"
        description="궁금한 점이나 불편한 점을 보내면 여기에서 답을 볼 수 있어요."
        action={
          <button type="button" className={secondaryButton}>
            문의하기
          </button>
        }
      />
      <LoadStatus status="loading" copy={copy}>
        <ListSkeleton rows={2} meta trailing />
      </LoadStatus>
      <LoadStatus status="slow" copy={copy}>
        <ListSkeleton rows={2} meta trailing />
      </LoadStatus>
      <LoadStatus status="unavailable" copy={copy} onRetry={() => {}} />
    </div>
  );
}

const meta = {
  title: 'UI/Feedback',
  component: FeedbackStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '운영 화면이 함께 쓰는 상태 조각: 줄 끝 상태 낱말(색은 낱말에 더할 뿐 대신하지 않음), 빈 목록(아이콘·한 줄·다음 행동), 읽기의 세 상태(읽는 중의 자리, 그 위의 오래 걸림 안내, 실패와 다시 불러오기). 읽는 중의 자리는 0.3초 뒤에 보입니다.',
      },
    },
  },
} satisfies Meta<typeof FeedbackStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
