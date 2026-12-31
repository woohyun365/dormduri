import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from '@/components/ui/Button';
import { BaseBottomSheet } from '../overlays/BaseBottomSheet';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/BaseBottomSheet',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/overlays/BaseBottomSheet.tsx',
    pages: '매칭, 룸메이트, 프로필',
    instead: '`@/screens/ui/overlay`의 `ReadingDialog`(UI/Dialogs)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  name: '열림',
  render: () => (
    <BaseBottomSheet isOpen onClose={nothing} title="제목" footer={<Button fullWidth>확인</Button>}>
      <p className="p-5 text-sm">본문이 들어가는 자리입니다.</p>
    </BaseBottomSheet>
  ),
};
