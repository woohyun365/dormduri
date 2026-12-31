import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Chip } from '@/components/ui/Chip';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/Chip',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'components/ui/Chip.tsx',
    pages: '첫 화면의 건물 고르기, 프로필',
    instead: '`@/screens/ui/form`의 `ChoiceGroup`(Auth/Components/Choices)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Looks: Story = {
  name: '모양',
  render: () => (
    <div className="flex flex-wrap items-center gap-3 p-5">
      <Chip label="조용한 편" selected />
      <Chip label="보통" />
      <Chip label="고를 수 없음" disabled />
      <Chip label="이름표" variant="badge" />
    </div>
  ),
};
