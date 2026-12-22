import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { noticeEnded } from '../../../ui/__stories__/notice-fixtures';
import { NewNoticeScreen } from '../NewNoticeScreen';

// A new notice draft inside the console shell: blank, or with the text of an earlier notice.

const meta = {
  title: 'Notices/New',
  component: NewNoticeScreen,
  decorators: [consoleFrame],
  args: { source: null },
  parameters: { nextjs: { navigation: { pathname: '/notices/new' } } },
} satisfies Meta<typeof NewNoticeScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Blank: Story = {};

/** From an ended or withdrawn notice: its text and importance, every time left to choose. */
export const FromEarlierNotice: Story = { args: { source: noticeEnded } };

/** A maintenance notice asks for the maintenance times; the preview shows them in the band. */
export const Maintenance: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(
      canvas.getByRole('textbox', { name: '제목' }),
      '12월 5일 새벽 서비스 점검',
    );
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: '중요도' }), 'MAINTENANCE');
    await canvas.findByLabelText('점검 시작(KST)');
  },
};

/** Empty fields: the save names each one before calling the BFF. */
export const SaveRefused: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '초안 저장' }));
    await canvas.findByText(/저장할 수 없습니다\. 제목을 입력하세요\./u);
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
