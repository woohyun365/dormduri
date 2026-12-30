import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ListPane, PaneList, PaneRow } from '../list';
import { inAuthRoot } from './authRootDecorator';

// The list beside a detail page (from 2xl) in its three states.
function PaneStates() {
  return (
    <div className="flex max-w-96 flex-col gap-8">
      <ListPane title="공지" href="#all" list={{ status: 'ready', value: ['점검', '개정'] }}>
        {(titles) => (
          <PaneList>
            {titles.map((title, at) => (
              <PaneRow
                key={title}
                href={`#${title}`}
                title={title}
                note="12월 14일"
                current={at === 0}
              />
            ))}
          </PaneList>
        )}
      </ListPane>
      <ListPane title="공지" href="#all" list={{ status: 'loading' }}>
        {() => null}
      </ListPane>
      <ListPane title="공지" href="#all" list={{ status: 'unavailable' }}>
        {() => null}
      </ListPane>
    </div>
  );
}

const meta = {
  title: 'UI/ListPane',
  component: PaneStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '큰 창(2xl부터) 상세 옆 목록 칸: 연 줄을 표시하고, 읽는 중·실패는 한 줄로 알린 뒤 상세는 그대로 둡니다.',
      },
    },
  },
} satisfies Meta<typeof PaneStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
