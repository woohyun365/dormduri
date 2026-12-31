import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from '@/components/ui/Button';
import { CounterpartActionFooter } from '../counterpart-card/CounterpartActionFooter';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/CounterpartActionFooter',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/counterpart-card/CounterpartActionFooter.tsx',
    pages: '매칭, 룸메이트',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Footer: Story = {
  name: '카드 아래',
  render: () => (
    <div className="max-w-sm p-5">
      <CounterpartActionFooter>
        <Button fullWidth>매칭 요청</Button>
      </CounterpartActionFooter>
    </div>
  ),
};
