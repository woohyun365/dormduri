import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ErrorScreen } from '../components/ErrorScreen';

// The whole service that could not load (app/global-error.tsx, in place of the root layout), with the other
// exception screens under Exception/Page (Owner C5-HF2). The product page follows the OS color setting (auto);
// dark and light show each palette.
const meta = {
  title: 'Exception/Page/Service Error',
  component: ErrorScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '서비스 전체를 불러오지 못했을 때(root layout 오류). 위에 로고, 가운데 예외 화면 그림 카드에 제목, 한 줄 안내, 새로고침·홈으로를 둡니다. 오류 정보는 보이지 않습니다. 카드는 두 판 모두 dark 면이고 카드 밖은 OS 색 설정을 따릅니다.',
      },
      story: { inline: false, height: '760px' },
    },
  },
  args: { scope: 'global', onRecover: fn(), palette: 'dark' },
  argTypes: {
    scope: { table: { disable: true } },
    onRecover: { table: { disable: true } },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ErrorScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
