import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Button } from '@/components/ui/Button';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/Button',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'components/ui/Button.tsx',
    pages: '첫 화면의 건물 고르기, 프로필, 로그인 상태를 확인하지 못한 화면',
    instead: '`@/screens/ui/controls`의 단추 모양(UI/Buttons)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Looks: Story = {
  name: '모양',
  render: () => (
    <div className="flex flex-wrap gap-3 p-5">
      <Button>저장하기</Button>
      <Button variant="secondary">다음</Button>
      <Button variant="outline">취소</Button>
      <Button variant="danger">탈퇴하기</Button>
      <Button disabled>저장하기</Button>
      <Button loading>저장하기</Button>
    </div>
  ),
};
