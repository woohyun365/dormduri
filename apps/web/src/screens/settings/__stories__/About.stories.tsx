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
          '서비스 정보(`/settings/about`). build가 담은 버전과 꾸러미마다의 이름·버전·라이선스를 한 화면에 둡니다(견본 값 몇 개). 1024 이상에서는 설정 목록이 없으므로 이용약관과 개인정보 처리방침으로 가는 줄도 있습니다.',
      },
    },
  },
  args: {
    version: 'a1b2c3d',
    licenses: [
      { name: 'next', version: '16.0.0', license: 'MIT' },
      { name: 'react', version: '19.2.0', license: 'MIT' },
      { name: 'lucide-react', version: '0.500.0', license: 'ISC' },
      { name: 'zod', version: '4.1.0', license: 'MIT' },
    ],
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof AboutScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
