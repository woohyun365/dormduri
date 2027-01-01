import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReportSheet } from '../ReportSheet';
import { nothing, oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ReportSheet',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/ReportSheet.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  name: '신고',
  render: () => <ReportSheet isOpen onClose={nothing} onSubmit={nothing} />,
};
