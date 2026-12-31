import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { buildProfileDetailFooter } from '../profile-detail/ProfileDetailFooter';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileDetailFooter',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/profile-detail/ProfileDetailFooter.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const States: Story = {
  name: '상태',
  render: () => (
    <div className="flex max-w-sm flex-col gap-3 p-5">
      {buildProfileDetailFooter({ onRequestMatch: nothing })}
      {buildProfileDetailFooter({
        onRequestMatch: nothing,
        matchButtonState: { type: 'MATCHED', label: '매칭됨' },
      })}
      {buildProfileDetailFooter({
        onRequestMatch: nothing,
        matchButtonState: { type: 'BLOCKED', label: '차단됨' },
      })}
    </div>
  ),
};
