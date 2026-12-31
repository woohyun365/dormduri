import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Skeleton, SkeletonCard } from '../feedback/Skeleton';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/Skeleton',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/feedback/Skeleton.tsx',
    pages: '매칭, 룸메이트, 메인이 열리는 동안의 틀',
    instead: '`@/screens/ui/feedback`의 `Skeleton`·`Bar`·`Spot`(UI/Feedback)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Places: Story = {
  name: '자리',
  render: () => (
    <div className="flex max-w-sm flex-col gap-3 p-5">
      <Skeleton width="60%" />
      <SkeletonCard />
    </div>
  ),
};
