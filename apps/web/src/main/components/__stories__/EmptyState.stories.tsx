import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Ban } from 'lucide-react';
import { EmptyState } from '../feedback/EmptyState';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/EmptyState',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/feedback/EmptyState.tsx',
    pages: '프로필의 차단 관리',
    instead: '`@/screens/ui/feedback`의 `EmptyState`(UI/Feedback)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  name: '비어 있을 때',
  render: () => (
    <EmptyState
      icon={<Ban className="size-8" />}
      message="차단한 회원이 없어요"
      action={{ label: '돌아가기', onClick: nothing }}
    />
  ),
};
