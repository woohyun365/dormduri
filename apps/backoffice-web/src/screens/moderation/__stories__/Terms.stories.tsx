import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  noTerms,
  terms,
  termSaved,
  termSavedUnchecked,
} from '../../../ui/__stories__/moderation-fixtures';
import { activeCaseOperator } from '../../../ui/__stories__/user-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { TermsScreen } from '../TermsScreen';

// 금칙어 사전 inside the console shell: the words, the filter and the drawer that adds or changes one.

const TERMS = '/api/moderation/terms';

const meta = {
  title: 'Moderation/Terms',
  component: TermsScreen,
  decorators: [consoleFrame],
  args: { list: terms, address: {} },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: '/moderation/terms' } },
  },
} satisfies Meta<typeof TermsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;
type Play = NonNullable<Story['play']>;

const openNew: Play = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: '금칙어 추가' }));
  await canvas.findByRole('dialog');
};

const add: Play = async (context) => {
  const { canvas, userEvent } = context;
  await openNew(context);
  await userEvent.type(canvas.getByLabelText('말', { selector: '#term-text' }), '예시금칙어');
  await userEvent.selectOptions(canvas.getByLabelText('사유'), 'REVIEW_FINDING');
  await userEvent.click(canvas.getByRole('button', { name: '추가' }));
};

export const Words: Story = {};
export const Empty: Story = { args: { list: noTerms } };
export const FilteredEmpty: Story = { args: { list: noTerms, address: { text: '없는말' } } };
export const NewWord: Story = { play: openNew };

export const ChangeWord: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '예시금칙어 고치기' }));
    await canvas.findByRole('dialog');
  },
};

export const Saved: Story = {
  beforeEach: () => answerBff({ [TERMS]: termSaved }),
  play: async (context) => {
    await add(context);
    await context.canvas.findByText(/저장했습니다/u);
  },
};

/** The word was saved and the check of the nicknames after it failed. */
export const SavedUnchecked: Story = {
  beforeEach: () => answerBff({ [TERMS]: termSavedUnchecked }),
  play: async (context) => {
    await add(context);
    await context.canvas.findByText(/다시 검사하지 못했습니다/u);
  },
};

export const SaveRefused: Story = {
  beforeEach: () => answerBff({ [TERMS]: bffFailure(409, 'conflict') }),
  play: async (context) => {
    await add(context);
    await context.canvas.findByRole('alert');
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
export const NarrowNewWord: Story = { ...NewWord, globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="금칙어 사전" />,
  parameters: { consoleSession: activeAuditor },
};
