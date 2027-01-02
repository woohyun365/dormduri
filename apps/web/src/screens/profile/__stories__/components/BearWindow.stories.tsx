import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { authRootProps } from '@/screens/ui/form';
import '@/styles/authFont';
import { BearWindow } from '../../components/BearWindow';

// The window over a page as tall as the screen, whose ground is dimmed all the way down.
function onPage(palette: 'light' | 'dark'): Decorator {
  const { className, ...root } = authRootProps(palette, 'shell');
  function Page(Story: Parameters<Decorator>[0]) {
    return (
      <div {...root} className={`${className} min-h-svh`}>
        <Story />
      </div>
    );
  }
  return Page;
}

const meta = {
  title: 'Profile/Components/BearWindow',
  component: BearWindow,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      story: { inline: false, iframeHeight: 700 },
      description: {
        component:
          '회원이 자기 곰두리를 바꾸는 창입니다(Owner 2027-01-01). 위의 큰 얼굴은 지금 고른 곰두리이고, 아홉 얼굴은 화살표 키로 고르는 radio입니다. 지금 곰두리를 그대로 두고 변경하기를 누르면 보내지 않고 닫습니다. 낮은 화면에서는 얼굴만 스크롤하고, 제목과 단추만으로 차는 화면에서는 창 전체가 스크롤합니다.',
      },
    },
  },
  args: { bear: 'headphones', change: 'idle', onKeep: fn(), onChange: fn() },
  argTypes: { change: { control: 'radio', options: ['idle', 'running', 'failed'] } },
} satisfies Meta<typeof BearWindow>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본', decorators: [onPage('light')] };
export const Dark: Story = { name: '기본 · dark', decorators: [onPage('dark')] };
export const First: Story = {
  name: '고른 적이 없음',
  args: { bear: 'plain' },
  decorators: [onPage('light')],
};
export const Running: Story = {
  name: '바꾸는 중',
  args: { change: 'running' },
  decorators: [onPage('light')],
};
export const Failed: Story = {
  name: '바꾸지 못함',
  args: { change: 'failed' },
  decorators: [onPage('light')],
};
export const FailedDark: Story = {
  name: '바꾸지 못함 · dark',
  args: { change: 'failed' },
  decorators: [onPage('dark')],
};
