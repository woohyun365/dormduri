import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Bell, Megaphone } from 'lucide-react';
import { StatusBadge } from '../feedback';
import { ItemList, ItemRow, ListPane } from '../list';
import { inAuthRoot } from './authRootDecorator';

// Rows of one bordered list and the list beside a detail page (from 2xl) in its three states.
function ListStates() {
  return (
    <div className="flex max-w-reading flex-col gap-8">
      <ItemList label="알림">
        <ItemRow
          href="#unread"
          icon={Bell}
          title="문의에 답변이 왔어요"
          description="계정 복구 문의"
          meta="오늘 09:12"
          unread
          unreadLabel="안 읽음"
        />
        <ItemRow href="#read" icon={Megaphone} title="12월 24일 새벽 점검" meta="어제" />
        <ItemRow
          title="채팅 신고"
          description="신고한 대화를 검토하고 있어요."
          meta="12월 18일"
          trailing={<StatusBadge tone="brand">검토 중</StatusBadge>}
          below={
            <a href="#appeal" className="text-body-sm underline underline-offset-4">
              결과에 이의 신청하기
            </a>
          }
        />
      </ItemList>
      <div className="flex max-w-96 flex-col gap-8">
        <ListPane title="공지" href="#all" list={{ status: 'ready', value: ['점검', '개정'] }}>
          {(titles) => (
            <ItemList>
              {titles.map((title, at) => (
                <ItemRow key={title} href={`#${title}`} title={title} current={at === 0} />
              ))}
            </ItemList>
          )}
        </ListPane>
        <ListPane title="공지" href="#all" list={{ status: 'loading' }}>
          {() => null}
        </ListPane>
        <ListPane title="공지" href="#all" list={{ status: 'slow' }}>
          {() => null}
        </ListPane>
        <ListPane title="공지" href="#all" list={{ status: 'unavailable' }}>
          {() => null}
        </ListPane>
      </div>
    </div>
  );
}

const meta = {
  title: 'UI/ItemList',
  component: ListStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '테두리 하나의 목록 줄: 아이콘·제목·아래 줄·작은 줄, 오른쪽 상태. 안 읽은 줄은 점과 굵은 제목, 화면 낭독기에는 "안 읽음" 낱말로 알립니다. 큰 창(2xl부터) 상세 옆 목록 칸은 연 줄을 표시하고, 읽는 중·실패는 한 줄로 알린 뒤 상세는 그대로 둡니다.',
      },
    },
  },
} satisfies Meta<typeof ListStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
