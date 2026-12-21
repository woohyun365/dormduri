import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { LicensesScreen } from '../components/AboutScreen';

// The open source licenses (/settings/about/licenses), drawn with a few sample entries.
const meta = {
  title: 'Settings/Page/Licenses',
  component: LicensesScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '오픈소스 라이선스(`/settings/about/licenses`). build 때 만든 목록의 꾸러미마다 이름·버전·라이선스를 둡니다(견본 값 몇 개).',
      },
    },
  },
  args: {
    entries: [
      { name: 'next', version: '16.0.0', license: 'MIT' },
      { name: 'react', version: '19.2.0', license: 'MIT' },
      { name: 'lucide-react', version: '0.500.0', license: 'ISC' },
      { name: 'zod', version: '4.1.0', license: 'MIT' },
    ],
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof LicensesScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
