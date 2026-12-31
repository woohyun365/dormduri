import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MainTabHeaderFrame } from '../layout/MainTabHeaderFrame';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/MainTabHeaderFrame',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/layout/MainTabHeaderFrame.tsx',
    pages: '매칭, 룸메이트',
    instead: '`@/screens/ui/frame`의 `ServicePage`(UI/ServicePage)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Tones: Story = {
  name: '종류',
  render: () => (
    <div className="flex flex-col gap-6">
      <MainTabHeaderFrame sticky={false}>매칭 현황</MainTabHeaderFrame>
      <MainTabHeaderFrame sticky={false} tone="primary" width="home">
        돔두리
      </MainTabHeaderFrame>
    </div>
  ),
};
