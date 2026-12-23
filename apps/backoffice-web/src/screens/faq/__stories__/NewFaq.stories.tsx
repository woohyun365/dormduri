import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { activeContentEditor } from '../../../ui/__stories__/notice-fixtures';
import { NewFaqScreen } from '../NewFaqScreen';

const meta = {
  title: 'FAQ/New',
  component: NewFaqScreen,
  decorators: [consoleFrame],
  parameters: {
    nextjs: { navigation: { pathname: '/faq/new' } },
    consoleSession: activeContentEditor,
  },
} satisfies Meta<typeof NewFaqScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Blank: Story = {};

/** Empty fields: the save names each one before calling the BFF. */
export const SaveRefused: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '초안 저장' }));
    await canvas.findByText('저장할 수 없습니다. 질문을 입력하세요. 답을 입력하세요.');
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
