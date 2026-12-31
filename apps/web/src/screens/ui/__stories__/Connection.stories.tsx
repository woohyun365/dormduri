import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { ConnectionNotice } from '../connection';
import { inAuthRoot } from './authRootDecorator';

const meta = {
  title: 'UI/Connection',
  component: ConnectionNotice,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      // The notice stands at the bottom of the window, so every story has a window of its own.
      story: { inline: false, height: '12rem' },
      description: {
        component:
          '연결이 느리거나 끊긴 동안의 안내(Owner 2026-12-28). 화면은 그대로 두고 아래 가운데에 하나만 뜹니다. root layout의 `connection/ConnectionWatch.tsx`가 한 번 그리므로 화면은 따로 만들지 않습니다. 화면 읽기 프로그램은 보이는 상자가 아니라 `role="status"` 한 줄로 듣습니다.',
      },
    },
  },
  args: { phase: 'retrying', shown: true, onRetry: fn(), palette: 'light' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
  decorators: [
    (Story, context) =>
      inAuthRoot(context.args.palette === 'dark' ? 'dark' : 'light')(
        () => (
          <div className="min-h-svh">
            <Story />
          </div>
        ),
        context,
      ),
  ],
} satisfies Meta<typeof ConnectionNotice>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Retrying: Story = { name: '다시 시도하는 중' };
export const RetryingDark: Story = {
  name: '다시 시도하는 중 · dark',
  args: { palette: 'dark' },
};
export const Offered: Story = { name: '오래 이어질 때', args: { phase: 'offered' } };
export const OfferedDark: Story = {
  name: '오래 이어질 때 · dark',
  args: { phase: 'offered', palette: 'dark' },
};
export const Asking: Story = { name: '눌러서 다시 묻는 중', args: { phase: 'asking' } };
