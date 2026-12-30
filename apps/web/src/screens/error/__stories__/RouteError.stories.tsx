import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { errorCopy } from '../model/errorCopy';
import { ErrorScreen } from '../components/ErrorScreen';

// A screen that could not load (app/error.tsx), with the other exception screens under Exception/Page (Owner
// 2026-12-12). The product page follows the OS color setting (auto); dark and light show each palette.
const meta = {
  title: 'Exception/Page/Route Error',
  component: ErrorScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '화면을 불러오지 못했을 때(route 오류). 위에 로고, 그 아래 넓은 새벽 그림(도착 화면과 같은 그림)과 제목, 한 줄 안내, 새로고침 단추 하나를 둡니다. 없는 주소의 화면과 같은 모양이고 카드는 없습니다. 홈은 위 로고로 갑니다. 오류 정보는 보이지 않습니다. 그림은 두 판 모두 dark이고 페이지는 OS 색 설정을 따릅니다.',
      },
      story: { inline: false, height: '760px' },
    },
  },
  args: { scope: 'route', onReload: fn(), palette: 'dark' },
  argTypes: {
    scope: { table: { disable: true } },
    onReload: { table: { disable: true } },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof ErrorScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
// Pressed: the mark turns, the button rests and a screen reader hears the reload.
export const Reloading: Story = {
  name: '새로고침 중',
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: errorCopy.reloadLabel }));
    await expect(args.onReload).toHaveBeenCalledTimes(1);
    await expect(canvas.getByRole('button', { name: errorCopy.reloadLabel })).toBeDisabled();
    await expect(canvas.getByRole('status')).toHaveTextContent(errorCopy.reloadingMessage);
  },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
