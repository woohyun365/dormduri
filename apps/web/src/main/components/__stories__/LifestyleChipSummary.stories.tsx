import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LifestyleChipSummary } from '../LifestyleChipSummary';
import { oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/LifestyleChipSummary',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/LifestyleChipSummary.tsx',
    pages: '프로필',
    instead: '`@/screens/ui/list`의 `FactRows`',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Summary: Story = {
  name: '생활 습관',
  render: () => (
    <div className="max-w-md p-5">
      <LifestyleChipSummary lifestyle={sampleProfile.lifestyle} />
    </div>
  ),
};
