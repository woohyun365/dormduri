import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff, bffFailure } from '../../../ui/__stories__/bff-stub';
import { STORY_PASSWORD, STORY_RESET_CODE } from '../../../ui/__stories__/fixtures';
import { authFrame } from '../../../ui/__stories__/frames';
import { PasswordResetScreen } from '../PasswordResetScreen';

// The reset code entry: the form, a refused code and the changed password that still asks for a new login.

const meta = {
  title: 'Auth/PasswordReset',
  component: PasswordResetScreen,
  decorators: [authFrame],
} satisfies Meta<typeof PasswordResetScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Form: Story = {};

const submit: NonNullable<Story['play']> = async ({ canvas, userEvent }) => {
  await userEvent.type(canvas.getByLabelText('재설정 code'), STORY_RESET_CODE);
  await userEvent.type(canvas.getByLabelText('새 비밀번호'), STORY_PASSWORD);
  await userEvent.type(canvas.getByLabelText('새 비밀번호 확인'), STORY_PASSWORD);
  await userEvent.click(canvas.getByRole('button', { name: '비밀번호 바꾸기' }));
};

/** A used, expired, revoked or unknown code reads the same. */
export const Refused: Story = {
  beforeEach: () =>
    answerBff({ '/api/auth/password-reset': bffFailure(401, 'authentication_failed') }),
  play: async (context) => {
    await submit(context);
    await context.canvas.findByRole('alert');
  },
};

export const Changed: Story = {
  beforeEach: () => answerBff({ '/api/auth/password-reset': {} }),
  play: async (context) => {
    await submit(context);
    await context.canvas.findByRole('status');
  },
};
