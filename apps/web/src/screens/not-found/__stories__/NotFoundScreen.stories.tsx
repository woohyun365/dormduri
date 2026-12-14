import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { NotFoundScreen } from '../NotFoundScreen';

// The not-found screen as app/not-found.tsx renders it for an address this site does not have, with the other
// exception screens under Exception/Page (Owner 2026-12-12). The product page follows the OS color setting (auto);
// the dark and light stories show each palette whatever the OS asks.

const meta = {
  title: 'Exception/Page/Not Found',
  component: NotFoundScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '없는 주소의 화면(404). 위에 로고, 가운데 그림 카드(도착 화면과 같은 새벽 그림 액자) 아래에 제목과 두 줄 안내를 둡니다. 단추는 없고 홈은 위 로고로 갑니다. 그림 액자는 두 판 모두 dark이고 페이지와 카드는 OS 색 설정을 따릅니다. 글꼴은 본문 글꼴입니다.',
      },
      story: { inline: false, height: '760px' },
    },
  },
  args: { palette: 'dark' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof NotFoundScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
