import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import type { AuthPalette } from '@/screens/ui/form';
import '@/styles/authFont';
import { SignupCampusStep, SignupGenderStep } from '../components/signup/SignupChoiceStep';
import { SignupCompleteStep } from '../components/signup/SignupCompleteStep';
import { SignupConsentStep } from '../components/signup/SignupConsentStep';
import { SignupEmailStep } from '../components/signup/SignupEmailStep';
import { SignupExitDialog } from '../components/signup/SignupExitDialog';
import { SignupFrame } from '../components/signup/SignupFrame';
import { SignupNicknameStep } from '../components/signup/SignupNicknameStep';
import { SignupPasswordStep } from '../components/signup/SignupPasswordStep';
import { SignupSchoolStep } from '../components/signup/SignupSchoolStep';
import { initialEmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { NO_CONSENT_CHECKS } from '../model/signupConsent';
import {
  signupAcademicCopy,
  signupConsentCopy,
  signupCredentialsCopy,
  signupExitCopy,
  signupResultCopy,
} from '../model/signupCopy';

// The signup steps in frame H in the states their controller draws (src/auth/flows/signup/SignupPageClient.tsx), in
// step order: each step's main state first, then its failures and the windows it opens. Dark is the default palette
// (Owner 2026-12-09) and each main state has its light story; the product page follows the OS color setting (auto).
// The legal documents are the API seed's. The handlers do nothing: the stories draw states, they do not call the BFF.
const email = 'student@kangwon.ac.kr';
const nickname = '곰두리';
const bundle = seedActiveLegalDocumentsBundle();

type EmailProps = Parameters<typeof SignupEmailStep>[0];
type ConsentProps = Parameters<typeof SignupConsentStep>[0];
type NicknameProps = Parameters<typeof SignupNicknameStep>[0];
type PasswordProps = Parameters<typeof SignupPasswordStep>[0];
type CampusProps = Parameters<typeof SignupCampusStep>[0];
type SchoolProps = Parameters<typeof SignupSchoolStep>[0];

function emailStep({ code, ...props }: Partial<Omit<EmailProps, 'code'>> & { code?: object } = {}) {
  return (
    <SignupEmailStep
      email={email}
      onEmailChange={fn()}
      verified={false}
      onNext={fn()}
      returned={null}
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

function consentStep(props: Partial<ConsentProps> = {}) {
  return (
    <SignupConsentStep
      documents={{ status: 'ready', bundle }}
      checks={NO_CONSENT_CHECKS}
      stale={false}
      onChecksChange={fn()}
      onRetry={fn()}
      onNext={fn()}
      onBack={fn()}
      {...props}
    />
  );
}

function nicknameStep(props: Partial<NicknameProps> = {}) {
  return (
    <SignupNicknameStep
      nickname=""
      check={{ status: 'unchecked' }}
      focus={null}
      onChange={fn()}
      onNext={fn()}
      onBack={fn()}
      {...props}
    />
  );
}

function passwordStep(props: Partial<PasswordProps> = {}) {
  return (
    <SignupPasswordStep
      email={email}
      values={{ password: '', passwordConfirm: '' }}
      errors={{}}
      focus={null}
      onChange={fn()}
      onNext={fn()}
      onBack={fn()}
      {...props}
    />
  );
}

const choice = { focus: null, onChange: fn(), onNext: fn(), onBack: fn() };
const campusStep = (props: Partial<CampusProps> = {}) => (
  <SignupCampusStep value={null} {...choice} {...props} />
);

const filledSchool = { campus: 'CHUNCHEON', collegeCode: 'CHUNCHEON_IT', birthYear: 2006 } as const;

function schoolStep(props: Partial<SchoolProps> = {}) {
  return (
    <SignupSchoolStep
      values={{ campus: 'CHUNCHEON', collegeCode: null, birthYear: null }}
      errors={{}}
      currentYear={2026}
      result={null}
      submitting={false}
      focus={null}
      onCollegeChange={fn()}
      onBirthYearChange={fn()}
      onSubmit={fn()}
      onBack={fn()}
      {...props}
    />
  );
}

function SignupPreview({
  children,
  palette,
  complete,
}: {
  children: ReactNode;
  palette: AuthPalette;
  complete?: boolean;
}) {
  return (
    <SignupFrame palette={palette} complete={complete}>
      {children}
    </SignupFrame>
  );
}

const meta = {
  title: 'Auth/Page/Signup',
  component: SignupPreview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '회원가입 화면(골격 H)의 다섯 단계, 아홉 질문: 학교 이메일과 코드, 동의, 닉네임과 비밀번호, 캠퍼스와 성별과 단과대·출생연도, 마침. 질문마다 주 상태 다음에 실패 갈래와 펼친 창(메일 도움말, 문서 보기, 나가기 확인, 단과대·출생연도 선택 창)이 있습니다. 상태마다 dark(기본)이고 주요 상태는 light 판이 있습니다. 제품은 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: { palette: 'dark', children: null },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
    children: { control: false },
  },
} satisfies Meta<typeof SignupPreview>;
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

export const EmailCodeWrong: Story = {
  name: '1 학교 이메일 · 코드 틀림',
  args: {
    children: emailStep({
      code: { ...codeAsked, code: '123456', codeError: emailCodeCopy.codeInvalid },
    }),
  },
};
export const EmailCodeWrongLight: Story = {
  ...EmailCodeWrong,
  name: '1 학교 이메일 · 코드 틀림 · light',
  args: { ...EmailCodeWrong.args, palette: 'light' },
};

export const EmailCodeExpired: Story = {
  name: '1 학교 이메일 · 코드 만료',
  args: {
    children: emailStep({
      code: {
        ...codeAsked,
        codeSecondsLeft: 0,
        requestWaitSeconds: 0,
        expired: true,
        codeError: emailCodeCopy.codeExpired,
      },
    }),
  },
};
export const EmailHelp: Story = {
  name: '1 학교 이메일 · 메일 도움말 펼침',
  args: { children: emailStep({ code: codeAsked, helpOpen: true }) },
};
export const EmailHelpLight: Story = {
  ...EmailHelp,
  name: '1 학교 이메일 · 메일 도움말 펼침 · light',
  args: { ...EmailHelp.args, palette: 'light' },
};

export const EmailAttemptsExhausted: Story = {
  name: '1 학교 이메일 · 시도 초과',
  args: {
    children: emailStep({
      code: {
        ...codeAsked,
        codeSecondsLeft: 0,
        requestWaitSeconds: 0,
        exhausted: true,
        notice: 'attempts-exhausted',
      },
    }),
  },
};
export const EmailRequestWait: Story = {
  name: '1 학교 이메일 · 요청 제한(429)',
  args: { children: emailStep({ code: { requestWaitSeconds: 42, notice: 'request-wait' } }) },
};
export const EmailRequestFailed: Story = {
  name: '1 학교 이메일 · 코드 요청 실패',
  args: { children: emailStep({ code: { notice: 'request-network' } }) },
};
export const EmailVerified: Story = {
  name: '1 학교 이메일 · 인증 뒤 되돌아옴',
  args: { children: emailStep({ verified: true }) },
};
export const EmailProofExpired: Story = {
  name: '1 학교 이메일 · 인증 만료로 되돌아옴',
  args: { children: emailStep({ returned: 'proof-expired' }) },
};
export const EmailRegistered: Story = {
  name: '1 학교 이메일 · 이미 가입된 이메일',
  args: { children: emailStep({ returned: 'already-registered' }) },
};
export const EmailNotInvited: Story = {
  name: '1 학교 이메일 · 베타 초대 밖 주소(403)',
  args: { children: emailStep({ code: { notice: 'request-not-invited' } }) },
};
export const EmailNotInvitedReturned: Story = {
  name: '1 학교 이메일 · 가입 완료 때 초대 밖으로 되돌아옴',
  args: { children: emailStep({ returned: 'not-invited' }) },
};

export const Consent: Story = {
  name: '2 필수 동의 · 필수 미동의',
  args: { children: consentStep() },
};
export const ConsentLight: Story = {
  ...Consent,
  name: '2 필수 동의 · 필수 미동의 · light',
  args: { ...Consent.args, palette: 'light' },
};

// The privacy policy, which has no checkbox: the longest document, with every kind of table.
export const ConsentPrivacy: Story = {
  name: '2 필수 동의 · 처리방침 보기',
  args: { children: consentStep() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: new RegExp(signupConsentCopy.privacyTitle, 'u') }),
    );
    await expect(screen.getByRole('dialog', { name: bundle.privacyPolicy.title })).toBeVisible();
  },
};
export const ConsentDocument: Story = {
  name: '2 필수 동의 · 문서 내용 보기',
  args: { children: consentStep() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const view = canvas.getByRole('button', {
      name: `${signupConsentCopy.view} (${signupConsentCopy.terms})`,
    });
    await userEvent.click(view);
    await expect(screen.getByRole('dialog', { name: bundle.termsOfService.title })).toBeVisible();
  },
};
export const ConsentDocumentLight: Story = {
  ...ConsentDocument,
  name: '2 필수 동의 · 문서 내용 보기 · light',
  args: { ...ConsentDocument.args, palette: 'light' },
};

export const ConsentStale: Story = {
  name: '2 필수 동의 · 문서가 바뀜',
  args: { children: consentStep({ stale: true }) },
};
export const ConsentLoading: Story = {
  name: '2 필수 동의 · 불러오는 중',
  args: { children: consentStep({ documents: { status: 'loading' } }) },
};
export const ConsentUnavailable: Story = {
  name: '2 필수 동의 · 문서 불러오기 실패',
  args: { children: consentStep({ documents: { status: 'unavailable' } }) },
};

export const Nickname: Story = {
  name: '3 닉네임 · 빈 칸',
  args: { children: nicknameStep() },
};
export const NicknameLight: Story = {
  ...Nickname,
  name: '3 닉네임 · 빈 칸 · light',
  args: { ...Nickname.args, palette: 'light' },
};
export const NicknameChecking: Story = {
  name: '3 닉네임 · 확인하는 중',
  args: {
    children: nicknameStep({ nickname, check: { status: 'checking', nicknameKey: nickname } }),
  },
};
export const NicknameTaken: Story = {
  name: '3 닉네임 · 사용 중',
  args: {
    children: nicknameStep({
      nickname,
      check: {
        status: 'rejected',
        nicknameKey: nickname,
        message: signupCredentialsCopy.nicknameTaken,
      },
    }),
  },
};
export const NicknameTakenLight: Story = {
  ...NicknameTaken,
  name: '3 닉네임 · 사용 중 · light',
  args: { ...NicknameTaken.args, palette: 'light' },
};
export const NicknameCheckFailed: Story = {
  name: '3 닉네임 · 확인 실패',
  args: {
    children: nicknameStep({
      nickname,
      check: {
        status: 'unavailable',
        nicknameKey: nickname,
        message: signupResultCopy.network.detail,
      },
    }),
  },
};

export const Password: Story = {
  name: '3 비밀번호 · 빈 칸',
  args: { children: passwordStep() },
};
export const PasswordLight: Story = {
  ...Password,
  name: '3 비밀번호 · 빈 칸 · light',
  args: { ...Password.args, palette: 'light' },
};
export const PasswordReady: Story = {
  name: '3 비밀번호 · 모두 통과',
  args: {
    children: passwordStep({
      values: { password: 'sample-password', passwordConfirm: 'sample-password' },
    }),
  },
};
export const PasswordShort: Story = {
  name: '3 비밀번호 · 조건에 맞지 않음',
  args: {
    children: passwordStep({
      values: { password: 'short', passwordConfirm: '' },
      errors: { password: '비밀번호는 10자 이상이어야 합니다.' },
    }),
  },
};
export const ExitConfirm: Story = {
  name: '3 닉네임 · 나가기 확인',
  args: {
    children: (
      <>
        {nicknameStep({ nickname })}
        <SignupExitDialog onStay={fn()} onLeave={fn()} />
      </>
    ),
  },
  play: async () => {
    const dialog = screen.getByRole('alertdialog', { name: signupExitCopy.title });
    await expect(within(dialog).getByRole('button', { name: signupExitCopy.stay })).toHaveFocus();
  },
};
export const ExitConfirmLight: Story = {
  ...ExitConfirm,
  name: '3 닉네임 · 나가기 확인 · light',
  args: { ...ExitConfirm.args, palette: 'light' },
};

export const CampusChoice: Story = {
  name: '4 캠퍼스 · 고르기 전',
  args: { children: campusStep() },
};
export const CampusChoiceLight: Story = {
  ...CampusChoice,
  name: '4 캠퍼스 · 고르기 전 · light',
  args: { ...CampusChoice.args, palette: 'light' },
};
export const CampusOutside: Story = {
  name: '4 캠퍼스 · 춘천 밖',
  args: { children: campusStep({ value: 'SAMCHEOK' }) },
};
export const CampusOutsideLight: Story = {
  ...CampusOutside,
  name: '4 캠퍼스 · 춘천 밖 · light',
  args: { ...CampusOutside.args, palette: 'light' },
};
export const CampusMissing: Story = {
  name: '4 캠퍼스 · 고르지 않고 다음',
  args: { children: campusStep({ error: signupAcademicCopy.campusRequired }) },
};
export const Gender: Story = {
  name: '4 성별 · 고름',
  args: { children: <SignupGenderStep value="F" {...choice} /> },
};
export const GenderLight: Story = {
  ...Gender,
  name: '4 성별 · 고름 · light',
  args: { ...Gender.args, palette: 'light' },
};

export const School: Story = {
  name: '4 단과대·출생연도 · 고르기 전',
  args: { children: schoolStep() },
};
export const SchoolLight: Story = {
  ...School,
  name: '4 단과대·출생연도 · 고르기 전 · light',
  args: { ...School.args, palette: 'light' },
};

async function openPicker(canvasElement: HTMLElement, label: string) {
  await userEvent.click(within(canvasElement).getByRole('combobox', { name: new RegExp(label) }));
  await expect(screen.getByRole('listbox')).toBeVisible();
}
export const SchoolCollege: Story = {
  name: '4 단과대·출생연도 · 단과대 선택 창',
  args: { children: schoolStep() },
  play: async ({ canvasElement }) => openPicker(canvasElement, signupAcademicCopy.collegeLabel),
};
export const SchoolCollegeLight: Story = {
  ...SchoolCollege,
  name: '4 단과대·출생연도 · 단과대 선택 창 · light',
  args: { ...SchoolCollege.args, palette: 'light' },
};
export const SchoolBirthYear: Story = {
  name: '4 단과대·출생연도 · 출생연도 선택 창',
  args: { children: schoolStep() },
  play: async ({ canvasElement }) => openPicker(canvasElement, signupAcademicCopy.birthYearLabel),
};
export const SchoolMissing: Story = {
  name: '4 단과대·출생연도 · 빈 칸으로 가입하기',
  args: {
    children: schoolStep({
      errors: {
        collegeCode: signupAcademicCopy.collegeRequired,
        birthYear: signupAcademicCopy.birthYearRequired,
      },
    }),
  },
};
export const SchoolReady: Story = {
  name: '4 단과대·출생연도 · 모두 고름',
  args: { children: schoolStep({ values: filledSchool }) },
};
export const SchoolReadyLight: Story = {
  ...SchoolReady,
  name: '4 단과대·출생연도 · 모두 고름 · light',
  args: { ...SchoolReady.args, palette: 'light' },
};

export const SubmitFailed: Story = {
  name: '4 단과대·출생연도 · 네트워크 실패',
  args: {
    children: schoolStep({
      values: filledSchool,
      result: { kind: 'network', waitSeconds: 0 },
    }),
  },
};
export const SubmitCapacity: Story = {
  name: '4 단과대·출생연도 · 가입 지연(503)',
  args: {
    children: schoolStep({
      values: filledSchool,
      result: { kind: 'capacity', waitSeconds: 2 },
    }),
  },
};
export const SubmitCapacityLight: Story = {
  ...SubmitCapacity,
  name: '4 단과대·출생연도 · 가입 지연(503) · light',
  args: { ...SubmitCapacity.args, palette: 'light' },
};

export const SubmitThrottled: Story = {
  name: '4 단과대·출생연도 · 요청 반복 제한(429)',
  args: {
    children: schoolStep({
      values: filledSchool,
      result: { kind: 'throttled', waitSeconds: 42 },
    }),
  },
};

export const Complete: Story = {
  name: '5 가입 완료',
  args: { children: <SignupCompleteStep nickname={nickname} />, complete: true },
};
export const CompleteLight: Story = {
  ...Complete,
  name: '5 가입 완료 · light',
  args: { ...Complete.args, palette: 'light' },
};

export const Auto: Story = {
  name: 'OS 설정 따름(auto)',
  args: { children: emailStep({ email: '' }), palette: 'auto' },
};
