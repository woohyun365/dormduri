import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Tabs } from '../controls';
import { inAuthRoot } from './authRootDecorator';

function TabsSample() {
  return (
    <div className="max-w-reading">
      <Tabs
        label="문의 상태"
        items={[
          { id: 'all', label: '전체', count: 3, panel: <p className="text-body">문의 세 건</p> },
          {
            id: 'open',
            label: '답변 중',
            count: 1,
            panel: <p className="text-body">답변 중인 문의 한 건</p>,
          },
          {
            id: 'done',
            label: '답변 완료',
            count: 2,
            panel: <p className="text-body">답변이 끝난 문의 두 건</p>,
          },
        ]}
      />
    </div>
  );
}

const meta = {
  title: 'UI/Tabs',
  component: TabsSample,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '탭(WAI-ARIA APG, 자동 선택): 탭 목록은 Tab 정지점 하나이고 화살표로 옮기면 그 탭의 내용이 보입니다. Home·End는 처음·끝 탭입니다. 숫자는 이름과 함께 읽힙니다.',
      },
    },
  },
} satisfies Meta<typeof TabsSample>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
