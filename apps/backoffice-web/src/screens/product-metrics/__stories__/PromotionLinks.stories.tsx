import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { activeOwner } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  noPromotionLinks,
  posterLink,
  promotionLinks,
} from '../../../ui/__stories__/product-metrics-fixtures';
import { LinksScreen } from '../LinksScreen';

// 홍보 링크 inside the console shell: the list, a new link and the QR code of a made one.

const meta = {
  title: 'Insights/Promotion links',
  component: LinksScreen,
  decorators: [consoleFrame],
  args: { list: promotionLinks, canWrite: true },
  parameters: {
    consoleSession: activeOwner,
    nextjs: { navigation: { pathname: '/insights/links' } },
  },
} satisfies Meta<typeof LinksScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

export const List: Story = {};
export const None: Story = { args: { list: noPromotionLinks } };

/** An operator who only reads the numbers makes no link and ends none. */
export const ReadOnly: Story = { args: { canWrite: false } };

const fillNew: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '링크 만들기' }));
  await userEvent.type(await canvas.findByLabelText('이름'), '기숙사 포스터');
  await userEvent.selectOptions(canvas.getByLabelText('경로'), '포스터·전단');
  await userEvent.selectOptions(canvas.getByLabelText('열릴 화면'), '가입');
  await userEvent.type(canvas.getByLabelText('링크에 붙는 이름'), 'dorm');
};
const create: Play = async (context) => {
  await fillNew(context);
  await context.userEvent.click(context.canvas.getByRole('button', { name: '만들기' }));
};

export const NewLink: Story = { play: fillNew };

export const UsedName: Story = {
  beforeEach: () => answerBff({ '/api/promotion-links': bffFailure(409, 'conflict') }),
  play: async (context) => {
    await create(context);
    await context.canvas.findByRole('alert');
  },
};

export const MadeLink: Story = {
  beforeEach: () => answerBff({ '/api/promotion-links': { link: posterLink } }),
  play: async (context) => {
    await create(context);
    await context.canvas.findByRole('img', { name: '기숙사 포스터 링크의 QR' });
  },
};

export const EndLink: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '기숙사 포스터 QR' }));
    await userEvent.click(await canvas.findByRole('button', { name: '링크 끝내기' }));
    await canvas.findByRole('alertdialog');
  },
};

const narrow = { globals: { viewport: { value: 'mobile390' } } } as const;
export const NarrowList: Story = { ...List, ...narrow };
export const NarrowNewLink: Story = { ...NewLink, ...narrow };
export const NarrowMadeLink: Story = { ...MadeLink, ...narrow };
