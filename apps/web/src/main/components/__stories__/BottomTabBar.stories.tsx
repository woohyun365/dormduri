import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BottomTabBar } from '../BottomTabBar';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/BottomTabBar',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/BottomTabBar.tsx',
    pages: '메인의 다섯 화면 모두',
    instead: '`@/screens/ui/frame`의 `ServiceBar`(UI/ServicePage)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Tabs: Story = {
  name: '탭',
  render: () => <BottomTabBar activeTab="home" badges={{ chat: 3 }} />,
};
export const Disabled: Story = {
  name: '운영 준비 중',
  render: () => <BottomTabBar activeTab="home" disabledTabs={['list', 'matching']} />,
};
