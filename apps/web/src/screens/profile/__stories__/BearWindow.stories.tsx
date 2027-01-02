import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { inAuthRoot } from '@/screens/ui/__stories__/authRootDecorator';
import '@/styles/authFont';
import { BearWindow } from '../components/BearWindow';

const meta = {
  title: 'Profile/Component/BearWindow',
  component: BearWindow,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      story: { inline: false, iframeHeight: 700 },
      description: {
        component:
          '회원이 자기 곰두리를 바꾸는 창입니다(Owner 2027-01-01). 위의 큰 얼굴은 지금 고른 곰두리이고, 아홉 얼굴은 화살표 키로 고르는 radio입니다. 지금 곰두리를 그대로 두고 변경하기를 누르면 보내지 않고 닫습니다. 낮은 화면에서는 얼굴만 스크롤합니다.',
      },
    },
  },
  args: { bear: 'headphones', change: 'idle', onKeep: fn(), onChange: fn() },
  argTypes: { change: { control: 'radio', options: ['idle', 'running', 'failed'] } },
} satisfies Meta<typeof BearWindow>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본', decorators: [inAuthRoot('light', 'shell')] };
export const Dark: Story = { name: '기본 · dark', decorators: [inAuthRoot('dark', 'shell')] };
export const First: Story = {
  name: '고른 적이 없음',
  args: { bear: 'plain' },
  decorators: [inAuthRoot('light', 'shell')],
};
export const Running: Story = {
  name: '바꾸는 중',
  args: { change: 'running' },
  decorators: [inAuthRoot('light', 'shell')],
};
export const Failed: Story = {
  name: '바꾸지 못함',
  args: { change: 'failed' },
  decorators: [inAuthRoot('light', 'shell')],
};
