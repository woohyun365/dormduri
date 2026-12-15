import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { inAuthRoot } from '@/screens/ui/__stories__/authRootDecorator';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { signupEmailCopy } from '../../model/signupCopy';

// A value the screen states instead of a field: the address a code was asked for, and the verified one.
function ValueStates() {
  return (
    <div className="flex max-w-110 flex-col gap-6">
      <AuthValue label={emailCodeCopy.emailLabel} value="student@kangwon.ac.kr" />
      <AuthValue
        label={signupEmailCopy.verifiedEmail}
        value="a-long-school-address.student@kangwon.ac.kr"
        badge={signupEmailCopy.verifiedBadge}
      />
    </div>
  );
}

const meta = {
  title: 'Auth/Components/Value',
  component: ValueStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '입력 칸이 아니라 화면이 알려 주는 값: 코드를 요청한 이메일, 인증된 이메일(초록 표시와 글). 긴 이메일은 줄을 바꿉니다.',
      },
    },
  },
} satisfies Meta<typeof ValueStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: 'light', decorators: [inAuthRoot('light')] };
