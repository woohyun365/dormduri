import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { AboutScreen } from '../components/AboutScreen';

// The service's information (/settings/about).
const meta = {
  title: 'Settings/Page/About',
  component: AboutScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '서비스 정보(`/settings/about`). 이용약관과 개인정보 처리방침으로 가는 줄과 build가 담은 버전을 둡니다.',
      },
    },
  },
  args: {
    version: 'a1b2c3d',
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof AboutScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
