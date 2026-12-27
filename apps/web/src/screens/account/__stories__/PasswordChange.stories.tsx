import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import {
  PasswordChangeScreen,
  type PasswordChangeEmailStep,
} from '../components/PasswordChangeScreen';
import { maskAccountEmail } from '../model/passwordChange';
import { passwordChangeCopy } from '../model/passwordChangeCopy';

const typed = {
  currentPassword: 'current-password-1',
  password: 'new-password-2',
  passwordConfirm: 'new-password-2',
};
const empty = { currentPassword: '', password: '', passwordConfirm: '' };
const newTyped = {
  currentPassword: '',
  password: 'new-password-2',
  passwordConfirm: 'new-password-2',
};
const ADDRESS = maskAccountEmail('student@kangwon.ac.kr');
const codeAsked: EmailCodeState = {
  ...initialEmailCodeState,
  phase: 'code',
  requestedEmail: ADDRESS,
  codeSecondsLeft: 581,
  requestWaitSeconds: 11,
};
const step = (patch: Partial<PasswordChangeEmailStep> = {}): PasswordChangeEmailStep => ({
  address: ADDRESS,
  code: initialEmailCodeState,
  verified: false,
  restarted: false,
  ...patch,
});

// The password change (frame K). Dark is the default palette (Owner 2026-12-09); the product
// page follows the OS color setting (auto).
const meta = {
  title: 'Account/Page/Password Change',
  component: PasswordChangeScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: `비밀번호 변경(\`/account/password\`, 골격 K). 현재 비밀번호와 새 비밀번호 두 번, 그 아래 조건 목록입니다. 현재 비밀번호가 틀리면 그 칸에만 알리고 잠그거나 로그아웃하지 않습니다. 로그인이 끝났으면 "${passwordChangeCopy.reauthenticate}"를 주 단추 바로 위에 두고 단추가 다시 로그인이 됩니다(Owner 2026-12-09). 현재 비밀번호를 모르면 "${passwordChangeCopy.forgot.action}"으로 가입 이메일(가린 모양)에 받은 인증 코드를 확인한 뒤 새 비밀번호로 바꿉니다. 코드 단계는 가입·비밀번호 찾기와 같은 부품이고, 새 비밀번호를 보낼 때 인증이 끝나 있으면 코드부터 다시 받습니다. 1024px 이상은 왼쪽에 계정 메뉴, 그보다 좁으면 돌아가기를 둡니다.`,
      },
    },
  },
  args: {
    email: 'student@kangwon.ac.kr',
    mode: 'current',
    emailStep: step(),
    values: empty,
    errors: {},
    result: null,
    submit: 'idle',
    reauthenticate: null,
    focus: null,
    onChange: fn(),
    onSubmit: fn(),
    onUseEmail: fn(),
    onUseCurrent: fn(),
    onRequestCode: fn(),
    onVerifyCode: fn(),
    onCodeChange: fn(),
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof PasswordChangeScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Typed: Story = { name: '입력함', args: { values: typed } };
export const CurrentInvalid: Story = {
  name: '현재 비밀번호 틀림',
  args: { values: typed, errors: { currentPassword: passwordChangeCopy.currentInvalid } },
};
export const Reauthenticate: Story = {
  name: '다시 로그인 필요',
  args: { values: typed, reauthenticate: { loginHref: '/login?next=%2Faccount%2Fpassword' } },
};
export const ReauthenticateLight: Story = {
  name: '다시 로그인 필요 · light',
  args: {
    values: typed,
    reauthenticate: { loginHref: '/login?next=%2Faccount%2Fpassword' },
    palette: 'light',
  },
};
export const Changed: Story = { name: '바꿈', args: { submit: 'changed' } };
export const Capacity: Story = {
  name: '처리 지연',
  args: { values: typed, result: { kind: 'capacity', waitSeconds: 0 } },
};
export const Throttled: Story = {
  name: '요청 제한',
  args: { values: typed, result: { kind: 'throttled', waitSeconds: 95 } },
};
export const EmailRequest: Story = { name: '이메일 인증 · 코드 받기', args: { mode: 'email' } };
export const EmailRequestLight: Story = {
  name: '이메일 인증 · 코드 받기 · light',
  args: { mode: 'email', palette: 'light' },
};
export const EmailRequestWait: Story = {
  name: '이메일 인증 · 요청 제한',
  args: {
    mode: 'email',
    emailStep: step({
      code: { ...initialEmailCodeState, requestWaitSeconds: 24, notice: 'request-wait' },
    }),
  },
};
export const EmailCode: Story = {
  name: '이메일 인증 · 코드 입력',
  args: { mode: 'email', emailStep: step({ code: { ...codeAsked, code: '1234' } }) },
};
export const EmailCodeInvalid: Story = {
  name: '이메일 인증 · 코드 틀림',
  args: {
    mode: 'email',
    emailStep: step({
      code: { ...codeAsked, code: '123456', codeError: emailCodeCopy.codeInvalid },
    }),
  },
};
export const EmailCodeExhausted: Story = {
  name: '이메일 인증 · 5번 틀림',
  args: {
    mode: 'email',
    emailStep: step({
      code: { ...codeAsked, code: '123456', exhausted: true, notice: 'attempts-exhausted' },
    }),
  },
};
export const EmailCodeExpired: Story = {
  name: '이메일 인증 · 시간 지남',
  args: {
    mode: 'email',
    emailStep: step({
      code: { ...codeAsked, codeSecondsLeft: 0, expired: true, requestWaitSeconds: 0 },
    }),
  },
};
export const EmailVerified: Story = {
  name: '이메일 인증 · 새 비밀번호',
  args: { mode: 'email', emailStep: step({ code: codeAsked, verified: true }), values: newTyped },
};
export const EmailVerifiedLight: Story = {
  name: '이메일 인증 · 새 비밀번호 · light',
  args: {
    mode: 'email',
    emailStep: step({ code: codeAsked, verified: true }),
    values: newTyped,
    palette: 'light',
  },
};
export const EmailRestarted: Story = {
  name: '이메일 인증 · 인증 만료로 다시',
  args: { mode: 'email', emailStep: step({ restarted: true }) },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
