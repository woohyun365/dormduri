import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileMoreMenu } from '../ProfileMoreMenu';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileMoreMenu',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/ProfileMoreMenu.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  name: '펼침',
  render: () => (
    <div className="relative h-40 max-w-sm">
      <ProfileMoreMenu isOpen onClose={nothing} onReport={nothing} onBlock={nothing} />
    </div>
  ),
};
