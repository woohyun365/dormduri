import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BlockManageSheet } from '../BlockManageSheet';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/BlockManageSheet',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/BlockManageSheet.tsx',
    pages: '프로필',
    instead: '차단 관리 화면(Safety/Page/Blocks)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Listed: Story = {
  name: '차단한 회원',
  render: () => (
    <BlockManageSheet
      isOpen
      onClose={nothing}
      onUnblock={nothing}
      blockedUsers={[
        { userId: 'b1', nickname: '감자두리', blockedAt: '2026-12-01T03:00:00.000Z' },
        { userId: 'b2', nickname: '곰두리', blockedAt: '2026-11-20T03:00:00.000Z' },
      ]}
    />
  ),
};
export const Empty: Story = {
  name: '없을 때',
  render: () => <BlockManageSheet isOpen onClose={nothing} onUnblock={nothing} blockedUsers={[]} />,
};
