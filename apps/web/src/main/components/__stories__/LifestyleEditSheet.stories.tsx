import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LifestyleEditSheet } from '../LifestyleEditSheet';
import { nothing, oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/LifestyleEditSheet',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/LifestyleEditSheet.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  name: '고치기',
  render: () => (
    <LifestyleEditSheet
      isOpen
      onClose={nothing}
      onSave={nothing}
      lifestyle={sampleProfile.lifestyle}
    />
  ),
};
export const Locked: Story = {
  name: '시즌 중',
  render: () => (
    <LifestyleEditSheet
      isOpen
      isLocked
      onClose={nothing}
      onSave={nothing}
      lifestyle={sampleProfile.lifestyle}
    />
  ),
};
