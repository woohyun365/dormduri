import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import {
  faqDraft,
  faqLong,
  faqPublished,
  faqUnplacedDraft,
} from '../../../ui/__stories__/faq-fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { activeContentEditor } from '../../../ui/__stories__/notice-fixtures';
import { FaqEditor } from '../FaqEditor';

// One FAQ article inside the console shell: a draft is written and published, a published one is changed or taken down.

const meta = {
  title: 'FAQ/Editor',
  component: FaqEditor,
  decorators: [consoleFrame],
  args: { article: faqDraft, canEdit: true, canPublish: true },
  parameters: {
    nextjs: { navigation: { pathname: `/faq/${faqDraft.id}` } },
    consoleSession: activeContentEditor,
  },
} satisfies Meta<typeof FaqEditor>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const typeQuestion: Play = async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByRole('textbox', { name: '질문' }), ' (개정)');
};

const confirm =
  (button: string, dialog: string): Play =>
  async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: button }));
    await canvas.findByRole('alertdialog', { name: dialog });
  };

export const Draft: Story = {};

/** It shows nowhere yet: the publication stays closed and says what to set. */
export const UnplacedDraft: Story = { args: { article: faqUnplacedDraft } };

export const UnsavedChanges: Story = {
  play: async (context) => {
    await typeQuestion(context);
    await context.canvas.findByText('저장하지 않은 변경이 있습니다. 저장한 뒤 게시하세요.');
  },
};

export const PublishConfirm: Story = { play: confirm('게시', 'FAQ 게시') };

export const JustPublished: Story = {
  beforeEach: () =>
    answerBff({
      [`/api/faq/articles/${faqDraft.id}/publication`]: {
        article: { ...faqDraft, published: true, updatedAt: '2026-12-01T01:00:20.000Z' },
      },
    }),
  play: async (context) => {
    await confirm('게시', 'FAQ 게시')(context);
    await context.userEvent.click(context.canvas.getByRole('button', { name: '게시하기' }));
    await context.canvas.findByText(/FAQ를 게시했습니다\./u);
  },
};

export const Published: Story = { args: { article: faqPublished } };

/** Another operator saved first: the API's conflict under the page title, the changes kept. */
export const SaveConflict: Story = {
  args: { article: faqPublished },
  beforeEach: () =>
    answerBff({
      [`/api/faq/articles/${faqPublished.id}/published`]: bffFailure(409, 'conflict'),
    }),
  play: async (context) => {
    await typeQuestion(context);
    await context.userEvent.click(
      context.canvas.getByRole('button', { name: '게시한 FAQ 고치기' }),
    );
    await context.canvas.findByRole('alert');
  },
};

export const WithdrawConfirm: Story = {
  args: { article: faqPublished },
  play: confirm('FAQ 내리기', 'FAQ 내리기'),
};

/** An operator with the edit permission alone writes drafts and only reads what members read. */
export const EditOnlyPublished: Story = { args: { article: faqPublished, canPublish: false } };

/** The longest question and a long answer, without a space to break at. */
export const LongContent: Story = { args: { article: faqLong } };

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const NarrowConfirm: Story = {
  args: { article: faqPublished },
  globals: { viewport: { value: 'mobile390' } },
  play: confirm('FAQ 내리기', 'FAQ 내리기'),
};
