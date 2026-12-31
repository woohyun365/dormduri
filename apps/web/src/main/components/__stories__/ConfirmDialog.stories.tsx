import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ConfirmDialog } from '../overlays/ConfirmDialog';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ConfirmDialog',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/overlays/ConfirmDialog.tsx',
    pages: '첫 화면의 건물 고르기, 프로필',
    instead: '`@/screens/ui/overlay`의 `QuestionDialog`(UI/Dialogs)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Asks: Story = {
  name: '묻기',
  render: () => (
    <ConfirmDialog
      isOpen
      onClose={nothing}
      onConfirm={nothing}
      title="건물을 바꿀까요?"
      message="배정 건물을 바꾸면 추천이 달라집니다."
      warning="시즌 중에는 한 번만 고를 수 있어요."
    />
  ),
};
export const Danger: Story = {
  name: '위험한 일',
  render: () => (
    <ConfirmDialog
      isOpen
      onClose={nothing}
      onConfirm={nothing}
      title="회원 차단"
      message="감자두리님을 차단하시겠습니까?"
      confirmLabel="차단하기"
      variant="danger"
    />
  ),
};
