import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PasswordRules } from '../form';
import { passwordRuleStates } from '../model/passwordRules';
import { inAuthRoot } from './authRootDecorator';

const email = 'student@kangwon.ac.kr';

function RuleStates() {
  return (
    <div className="flex max-w-110 flex-col gap-6">
      <PasswordRules states={passwordRuleStates({ password: '', email, confirmPassword: '' })} />
      <PasswordRules
        states={passwordRuleStates({ password: 'Password 한글', email, confirmPassword: 'other' })}
      />
      <PasswordRules
        states={passwordRuleStates({
          password: 'SafePassword123',
          email,
          confirmPassword: 'SafePassword123',
        })}
      />
    </div>
  );
}

const meta = {
  title: 'UI/PasswordRules',
  component: RuleStates,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '새 비밀번호 아래 두 열 조건 목록: 확인 전(표시 없는 회색 글), 맞음(초록 글과 체크), 틀림(빨간 글과 X). 표시는 글 뒤에 붙어 글이 움직이지 않습니다. 상태는 화면 낭독기에 글로도 읽힙니다.',
      },
    },
  },
} satisfies Meta<typeof RuleStates>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: '어두운 판', decorators: [inAuthRoot('dark')] };
export const Light: Story = { name: '밝은 판', decorators: [inAuthRoot('light')] };
