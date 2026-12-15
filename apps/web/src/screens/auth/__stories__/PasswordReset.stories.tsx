import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import type { AuthPalette } from '@/screens/ui/form';
import '@/styles/authFont';
import { NewPasswordStep } from '../components/passwordReset/NewPasswordStep';
import { PasswordResetCompleteStep } from '../components/passwordReset/PasswordResetCompleteStep';
import { PasswordResetEmailStep } from '../components/passwordReset/PasswordResetEmailStep';
import { PasswordResetFrame } from '../components/passwordReset/PasswordResetFrame';
import { initialEmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';

// The password reset steps in frame H in the states their controller draws
// (src/auth/flows/password-reset/PasswordResetPageClient.tsx), in step order: each step's main state first, then its
// failures. Dark is the default palette (Owner 2026-12-09) and each main state has its light story; the product page
// follows the OS color setting (auto). The handlers do nothing: the stories draw states, they do not call the BFF.
const email = 'student@kangwon.ac.kr';
const password = 'Dorm-life-2026';

type EmailProps = Parameters<typeof PasswordResetEmailStep>[0];
type PasswordProps = Parameters<typeof NewPasswordStep>[0];

function emailStep({ code, ...props }: Partial<Omit<EmailProps, 'code'>> & { code?: object } = {}) {
  return (
    <PasswordResetEmailStep
      email={email}
      onEmailChange={fn()}
      restarted={false}
      sessionUnavailable={false}
      redirecting={false}
      onRequestCode={fn()}
      onVerifyCode={fn()}
      onCodeChange={fn()}
      onReenterEmail={fn()}
      {...props}
      code={{ ...initialEmailCodeState, ...code }}
    />
  );
}

// A code asked for a moment ago: the resend button counts down.
const codeAsked = {
  phase: 'code',
  requestedEmail: email,
  codeSecondsLeft: 572,
  requestWaitSeconds: 12,
} as const;

function passwordStep(props: Partial<PasswordProps> = {}) {
  return (
    <NewPasswordStep
      email={email}
      values={{ password: '', passwordConfirm: '' }}
      errors={{}}
      result={null}
      submitting={false}
      focus={null}
      onChange={fn()}
      onSubmit={fn()}
      {...props}
    />
  );
}

const typed = { password, passwordConfirm: password };

function PasswordResetPreview({
  children,
  palette,
}: {
  children: ReactNode;
  palette: AuthPalette;
}) {
  return <PasswordResetFrame palette={palette}>{children}</PasswordResetFrame>;
}

const meta = {
  title: 'Auth/Page/Password Reset',
  component: PasswordResetPreview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '비밀번호 찾기 화면(골격 H)의 두 단계와 완료: 학교 이메일 인증, 새 비밀번호, 변경 완료. 단계마다 주 상태 다음에 실패 갈래가 있습니다. 어떤 상태도 그 이메일로 가입한 계정이 있는지 말하지 않습니다. 상태마다 dark(기본)이고 주요 상태는 light 판이 있습니다. 제품은 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: { palette: 'dark', children: null },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
    children: { control: false },
  },
} satisfies Meta<typeof PasswordResetPreview>;
export default meta;

type Story = StoryObj<typeof meta>;

export const EmailRequest: Story = {
  name: '1 학교 이메일 · 코드 요청 전',
  args: { children: emailStep({ email: '' }) },
};
export const EmailRequestLight: Story = {
  ...EmailRequest,
  name: '1 학교 이메일 · 코드 요청 전 · light',
  args: { ...EmailRequest.args, palette: 'light' },
};

export const EmailCode: Story = {
  name: '1 학교 이메일 · 코드 입력',
  args: { children: emailStep({ code: codeAsked }) },
};
export const EmailCodeLight: Story = {
  ...EmailCode,
  name: '1 학교 이메일 · 코드 입력 · light',
  args: { ...EmailCode.args, palette: 'light' },
};

export const EmailHelp: Story = {
  name: '1 학교 이메일 · 메일 도움말 펼침',
  args: { children: emailStep({ code: codeAsked, helpOpen: true }) },
};
export const EmailCodeWrong: Story = {
  name: '1 학교 이메일 · 코드 틀림',
  args: {
    children: emailStep({
      code: { ...codeAsked, code: '123456', codeError: emailCodeCopy.codeInvalid },
    }),
  },
};
export const EmailRequestWait: Story = {
  name: '1 학교 이메일 · 요청 제한(429)',
  args: { children: emailStep({ code: { requestWaitSeconds: 42, notice: 'request-wait' } }) },
};
export const EmailRestarted: Story = {
  name: '1 학교 이메일 · 인증 만료로 되돌아옴',
  args: { children: emailStep({ restarted: true }) },
};
export const EmailRestartedLight: Story = {
  ...EmailRestarted,
  name: '1 학교 이메일 · 인증 만료로 되돌아옴 · light',
  args: { ...EmailRestarted.args, palette: 'light' },
};
export const EmailSessionUnavailable: Story = {
  name: '1 학교 이메일 · 로그인 상태 확인 실패',
  args: { children: emailStep({ email: '', sessionUnavailable: true }) },
};
export const EmailRedirecting: Story = {
  name: '1 학교 이메일 · 로그인한 회원을 보내는 중',
  args: { children: emailStep({ email: '', redirecting: true }) },
};

export const NewPassword: Story = {
  name: '2 새 비밀번호 · 빈 칸',
  args: { children: passwordStep() },
};
export const NewPasswordLight: Story = {
  ...NewPassword,
  name: '2 새 비밀번호 · 빈 칸 · light',
  args: { ...NewPassword.args, palette: 'light' },
};

export const NewPasswordUnchanged: Story = {
  name: '2 새 비밀번호 · 지금 쓰는 비밀번호',
  args: {
    children: passwordStep({
      values: typed,
      errors: { password: '현재 비밀번호와 동일한 비밀번호는 사용할 수 없습니다.' },
    }),
  },
};
export const NewPasswordUnchangedLight: Story = {
  ...NewPasswordUnchanged,
  name: '2 새 비밀번호 · 지금 쓰는 비밀번호 · light',
  args: { ...NewPasswordUnchanged.args, palette: 'light' },
};
export const NewPasswordMismatch: Story = {
  name: '2 새 비밀번호 · 확인이 다름',
  args: { children: passwordStep({ values: { password, passwordConfirm: 'Dorm-life-2025' } }) },
};
export const NewPasswordNetwork: Story = {
  name: '2 새 비밀번호 · 저장 실패(네트워크)',
  args: {
    children: passwordStep({ values: typed, result: { kind: 'network', waitSeconds: 0 } }),
  },
};
export const NewPasswordCapacity: Story = {
  name: '2 새 비밀번호 · 처리 용량 초과(503)',
  args: {
    children: passwordStep({ values: typed, result: { kind: 'capacity', waitSeconds: 2 } }),
  },
};
export const NewPasswordCapacityLight: Story = {
  ...NewPasswordCapacity,
  name: '2 새 비밀번호 · 처리 용량 초과(503) · light',
  args: { ...NewPasswordCapacity.args, palette: 'light' },
};
export const NewPasswordThrottled: Story = {
  name: '2 새 비밀번호 · 요청 제한(429)',
  args: {
    children: passwordStep({ values: typed, result: { kind: 'throttled', waitSeconds: 42 } }),
  },
};
export const NewPasswordSubmitting: Story = {
  name: '2 새 비밀번호 · 저장 중',
  args: { children: passwordStep({ values: typed, submitting: true }) },
};

export const Complete: Story = {
  name: '3 변경 완료',
  args: { children: <PasswordResetCompleteStep /> },
};
export const CompleteLight: Story = {
  ...Complete,
  name: '3 변경 완료 · light',
  args: { ...Complete.args, palette: 'light' },
};
