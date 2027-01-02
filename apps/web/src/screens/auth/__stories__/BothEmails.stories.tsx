import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, fn, within } from 'storybook/test';
import '@/styles/authFont';
import type { AuthPalette } from '@/screens/ui/form';
import { initialEmailCodeState } from '@/screens/ui/model/emailCode';
import { LoginEmailOfferScreen } from '../components/LoginEmailOfferScreen';
import { LoginScreen } from '../components/LoginScreen';
import { SignupCampusStep } from '../components/signup/SignupChoiceStep';
import { SignupCodeStep } from '../components/signup/SignupCodeStep';
import { SignupCompleteStep } from '../components/signup/SignupCompleteStep';
import { SignupEmailStep } from '../components/signup/SignupEmailStep';
import { SignupFrame } from '../components/signup/SignupFrame';
import { SignupLoginEmailStep } from '../components/signup/SignupLoginEmailStep';
import { SignupStartStep } from '../components/signup/SignupStartStep';
import { bothEmailsLoginCopy, signupCodeCopy, signupStartCopy } from '../model/bothEmailsCopy';
import { INITIAL_LOGIN_FORM_VALUES } from '../model/loginForm';

// The login and signup with two addresses, drawn with example values: no page opens them yet.
const schoolEmail = 'student@kangwon.ac.kr';
const loginEmail = 'student@example.com';
const nickname = '곰두리';

const codeAsked = (requestedEmail: string) => ({
  ...initialEmailCodeState,
  phase: 'code' as const,
  requestedEmail,
  codeSecondsLeft: 572,
  requestWaitSeconds: 12,
});
const emailHandlers = {
  onEmailChange: fn(),
  onRequestCode: fn(),
  onVerifyCode: fn(),
  onCodeChange: fn(),
  onReenterEmail: fn(),
};
const move = { onNext: fn(), onBack: fn() };

function start(props: Partial<Parameters<typeof SignupStartStep>[0]> = {}) {
  return <SignupStartStep value={null} focus={null} onChange={fn()} onNext={fn()} {...props} />;
}
function schoolStep(props: Partial<Parameters<typeof SignupEmailStep>[0]> = {}) {
  return (
    <SignupEmailStep
      email=""
      code={initialEmailCodeState}
      verified={false}
      returned={null}
      redirecting={false}
      {...emailHandlers}
      {...move}
      {...props}
    />
  );
}
function codeStep(props: Partial<Parameters<typeof SignupCodeStep>[0]> = {}) {
  return <SignupCodeStep code="" focus={null} onChange={fn()} {...move} {...props} />;
}
function loginEmailStep(props: Partial<Parameters<typeof SignupLoginEmailStep>[0]> = {}) {
  return (
    <SignupLoginEmailStep
      email=""
      code={initialEmailCodeState}
      verified={false}
      {...emailHandlers}
      {...move}
      {...props}
    />
  );
}
const campusStep = (
  <SignupCampusStep
    value="SAMCHEOK"
    focus={null}
    onChange={fn()}
    notOpen={{ term: 1, campuses: ['SAMCHEOK', 'DOGYE'] }}
    {...move}
  />
);

function Preview({
  children,
  palette,
  complete,
}: {
  children: ReactNode;
  palette: AuthPalette;
  complete?: boolean;
}) {
  return (
    <SignupFrame palette={palette} complete={complete} bothEmails>
      {children}
    </SignupFrame>
  );
}

const meta = {
  title: 'Auth/Page/Two emails',
  component: Preview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '이메일 둘로 로그인하고, 학교 이메일이나 가입 코드로 가입하는 화면. 예시 값으로만 그리며 아직 어느 주소에도 걸지 않았습니다. 지금과 같은 단계(동의, 닉네임과 비밀번호, 성별, 단과대·출생연도)는 회원가입 story에 있습니다.',
      },
    },
  },
  args: { palette: 'dark', children: null },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
    children: { control: false },
  },
} satisfies Meta<typeof Preview>;
export default meta;

type Story = StoryObj<typeof meta>;
export const Login: Story = {
  name: '로그인',
  render: ({ palette }) => (
    <LoginScreen
      values={INITIAL_LOGIN_FORM_VALUES}
      fieldErrors={{}}
      uiError={null}
      routeStatus={null}
      submitting={false}
      redirecting={false}
      locked={false}
      waiting={false}
      waitSeconds={0}
      lastInvalidField={null}
      invalidSubmitCount={0}
      onEmailChange={fn()}
      onPasswordChange={fn()}
      onRememberMeChange={fn()}
      onSubmit={fn()}
      palette={palette}
      bothEmails
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText(bothEmailsLoginCopy.emailLabel)).toBeVisible();
    await expect(canvas.getByRole('link', { name: bothEmailsLoginCopy.signup })).toBeVisible();
  },
};
export const LoginLight: Story = {
  ...Login,
  name: '로그인 · light',
  args: { ...Login.args, palette: 'light' },
};

export const Start: Story = { name: '1 첫 질문', args: { children: start() } };
export const StartLight: Story = {
  ...Start,
  name: '1 첫 질문 · light',
  args: { ...Start.args, palette: 'light' },
};
export const StartMissing: Story = {
  name: '1 첫 질문 · 고르지 않고 다음',
  args: { children: start({ error: signupStartCopy.required }) },
};

export const SchoolEmail: Story = { name: '1 학교 이메일', args: { children: schoolStep() } };
export const SchoolEmailLight: Story = {
  ...SchoolEmail,
  name: '1 학교 이메일 · light',
  args: { ...SchoolEmail.args, palette: 'light' },
};
export const SchoolEmailHelp: Story = {
  name: '1 학교 이메일 · 코드 입력, 메일 도움말 펼침',
  args: {
    children: schoolStep({ email: schoolEmail, code: codeAsked(schoolEmail), helpOpen: true }),
  },
};

export const SignupCode: Story = { name: '1 가입 코드', args: { children: codeStep() } };
export const SignupCodeLight: Story = {
  ...SignupCode,
  name: '1 가입 코드 · light',
  args: { ...SignupCode.args, palette: 'light' },
};
export const SignupCodeUnusable: Story = {
  name: '1 가입 코드 · 쓸 수 없는 코드',
  args: { children: codeStep({ code: 'EXAMPLE', error: signupCodeCopy.unusable }) },
};
export const SignupCodeUnusableLight: Story = {
  ...SignupCodeUnusable,
  name: '1 가입 코드 · 쓸 수 없는 코드 · light',
  args: { ...SignupCodeUnusable.args, palette: 'light' },
};

export const LoginEmail: Story = {
  name: '2 자주 쓰는 이메일',
  args: { children: loginEmailStep() },
};
export const LoginEmailLight: Story = {
  ...LoginEmail,
  name: '2 자주 쓰는 이메일 · light',
  args: { ...LoginEmail.args, palette: 'light' },
};
export const LoginEmailCode: Story = {
  name: '2 자주 쓰는 이메일 · 코드 입력',
  args: { children: loginEmailStep({ email: loginEmail, code: codeAsked(loginEmail) }) },
};
export const LoginEmailCodeLight: Story = {
  ...LoginEmailCode,
  name: '2 자주 쓰는 이메일 · 코드 입력 · light',
  args: { ...LoginEmailCode.args, palette: 'light' },
};
export const LoginEmailVerified: Story = {
  name: '2 자주 쓰는 이메일 · 인증 뒤 되돌아옴',
  args: { children: loginEmailStep({ email: loginEmail, verified: true }) },
};

export const CampusNotOpen: Story = {
  name: '5 캠퍼스 · 열지 않은 캠퍼스',
  args: { children: campusStep },
};
export const CampusNotOpenLight: Story = {
  ...CampusNotOpen,
  name: '5 캠퍼스 · 열지 않은 캠퍼스 · light',
  args: { ...CampusNotOpen.args, palette: 'light' },
};

export const Complete: Story = {
  name: '마침',
  args: { complete: true, children: <SignupCompleteStep nickname={nickname} /> },
};
export const CompleteLight: Story = {
  ...Complete,
  name: '마침 · light',
  args: { ...Complete.args, palette: 'light' },
};
export const CompleteByCode: Story = {
  name: '마침 · 가입 코드로 들어옴',
  args: {
    complete: true,
    children: <SignupCompleteStep nickname={nickname} confirmBy="2027-03-30" />,
  },
};
export const CompleteByCodeLight: Story = {
  ...CompleteByCode,
  name: '마침 · 가입 코드로 들어옴 · light',
  args: { ...CompleteByCode.args, palette: 'light' },
};

const offer = { email: '', code: initialEmailCodeState, onLater: fn(), ...emailHandlers };
export const Offer: Story = {
  name: '가입한 회원에게 한 번 권하기',
  render: ({ palette }) => <LoginEmailOfferScreen {...offer} palette={palette} />,
};
export const OfferLight: Story = {
  ...Offer,
  name: '가입한 회원에게 한 번 권하기 · light',
  args: { ...Offer.args, palette: 'light' },
};
export const OfferCode: Story = {
  name: '가입한 회원에게 한 번 권하기 · 코드 입력',
  render: ({ palette }) => (
    <LoginEmailOfferScreen
      {...offer}
      email={loginEmail}
      code={codeAsked(loginEmail)}
      palette={palette}
    />
  ),
};
