import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AUTH_ACCOUNT_RESTRICTED_CODE, type LoginResponse } from '@repo/account-contract';
import { expect, fn, within } from 'storybook/test';
import '@/styles/authFont';
import { LoginScreen } from '../components/LoginScreen';
import { loginCopy } from '../model/loginCopy';
import { INITIAL_LOGIN_FORM_VALUES } from '../model/loginForm';
import { mapLoginResponseToErrorState } from '../model/loginResult';
import { mapLoginRouteStatus } from '../model/loginRouteStatus';

// The login screen in frame H in the states its controller draws
// (src/auth/flows/login/LoginPageClient.tsx). Dark is the default palette (Owner 2026-12-09) and each main state has
// its light story; the product page follows the OS color setting (auto). The handlers do nothing: the stories
// draw states, they do not call the BFF.
const typed = { email: 'student@kangwon.ac.kr', password: 'password123', rememberMe: false };

const meta = {
  title: 'Auth/Page/Login',
  component: LoginScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '로그인 화면(골격 H: PC·가로 태블릿은 그림 면과 화면 분할, 그보다 좁으면 한 열 카드). 빈 입력, 일반 실패, 5분 잠금(남은 시간은 잠긴 단추에), 로그인 상태 확인 실패(주의 상자 한 줄, 재시도 없음), 비밀번호 변경 뒤 안내(성공 상자, 상태 확인 실패와 같은 자리), 요청 반복 제한(429, IP 기준이라 남은 시간을 잠금처럼 단추에), 로그인 지연(503, 시간 없이 잠시 후), 이용 제한(맞는 비밀번호일 때만: 끝나는 시각·끝 없음·영구 정지와 이의 신청 문의 주소), 네트워크·서버 실패(입력 유지), 로그인 뒤 이동 중. 상태마다 dark(기본)이고 주요 상태는 light 판이 있습니다. 제품은 OS 색 설정(auto)을 따릅니다.',
      },
    },
  },
  args: {
    values: INITIAL_LOGIN_FORM_VALUES,
    fieldErrors: {},
    uiError: null,
    routeStatus: null,
    sessionUnavailable: false,
    submitting: false,
    redirecting: false,
    locked: false,
    waiting: false,
    waitSeconds: 0,
    lastInvalidField: null,
    invalidSubmitCount: 0,
    onEmailChange: fn(),
    onPasswordChange: fn(),
    onRememberMeChange: fn(),
    onSubmit: fn(),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof LoginScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const failure = {
  values: typed,
  uiError: { status: 'invalid', message: loginCopy.invalidCredentials },
} satisfies Story['args'];

const locked = {
  values: typed,
  uiError: { status: 'locked', message: loginCopy.locked, remainingSeconds: 300 },
  locked: true,
  waitSeconds: 272,
} satisfies Story['args'];

const sessionUnavailable = { sessionUnavailable: true } satisfies Story['args'];

const capacity = {
  values: typed,
  uiError: { status: 'capacity', message: loginCopy.capacity, retryAfterSeconds: 2 },
  waiting: true,
  waitSeconds: 2,
} satisfies Story['args'];

const throttled = {
  values: typed,
  uiError: { status: 'throttled', message: loginCopy.throttled, retryAfterSeconds: 60 },
  waiting: true,
  waitSeconds: 42,
} satisfies Story['args'];

// The restricted states as the result mapping draws them from the service's answer (VL-25).
const restrictedBy = (restriction: NonNullable<LoginResponse['restriction']>) =>
  ({
    values: typed,
    uiError: mapLoginResponseToErrorState(
      { success: false, code: AUTH_ACCOUNT_RESTRICTED_CODE, restriction },
      typed.email,
    ),
  }) satisfies Story['args'];
const restrictedUntil = restrictedBy({
  status: 'SUSPENDED',
  suspendedUntil: '2027-01-15T06:00:00.000Z',
});

export const Empty: Story = {
  name: '빈 입력',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: loginCopy.submit })).toBeEnabled();
  },
};
export const Failure: Story = { name: '일반 실패', args: failure };
export const Locked: Story = {
  name: '5분 잠금',
  args: locked,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: /계정 잠금 중/ });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleName(
      `${loginCopy.lockedSubmit} · ${loginCopy.remaining} 4분 32초`,
    );
  },
};
export const SessionUnavailable: Story = { name: '상태 확인 실패', args: sessionUnavailable };
export const PasswordResetComplete: Story = {
  name: '비밀번호 변경 뒤',
  args: { routeStatus: mapLoginRouteStatus('success') },
};
export const Throttled: Story = {
  name: '요청 반복 제한(429)',
  args: throttled,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: /로그인 제한 중/ });
    await expect(button).toBeDisabled();
    await expect(button).toHaveAccessibleName(
      `${loginCopy.throttledSubmit} · ${loginCopy.remaining} 42초`,
    );
  },
};
export const Capacity: Story = {
  name: '로그인 지연(503)',
  args: capacity,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      `${loginCopy.capacity}${loginCopy.retryLater}`,
    );
    await expect(canvas.getByRole('textbox', { name: loginCopy.emailLabel })).toHaveValue(
      typed.email,
    );
  },
};
export const RestrictedUntil: Story = {
  name: '이용 제한 · 끝나는 시각',
  args: restrictedUntil,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = canvas.getByRole('alert');
    await expect(alert).toHaveTextContent(loginCopy.restricted);
    await expect(alert).toHaveTextContent(loginCopy.restrictedUntil('2027년 1월 15일 오후 3:00'));
    await expect(alert).toHaveTextContent(loginCopy.restrictedAppeal);
    await expect(canvas.getByRole('button', { name: loginCopy.submit })).toBeEnabled();
  },
};
export const RestrictedOpenEnded: Story = {
  name: '이용 제한 · 끝 없음',
  args: restrictedBy({ status: 'SUSPENDED', suspendedUntil: null }),
};
export const RestrictedBanned: Story = {
  name: '이용 제한 · 영구 정지',
  args: restrictedBy({ status: 'BANNED' }),
};
export const NetworkFailure: Story = {
  name: '네트워크 실패',
  args: { values: typed, uiError: { status: 'network-error', message: loginCopy.network } },
};
export const ServerFailure: Story = {
  name: '서버 실패',
  args: { values: typed, uiError: { status: 'server-error', message: loginCopy.server } },
};
export const Redirecting: Story = {
  name: '로그인 뒤 이동 중',
  args: { values: typed, redirecting: true },
};

export const EmptyLight: Story = { name: '빈 입력 · light', args: { palette: 'light' } };
export const FailureLight: Story = {
  name: '일반 실패 · light',
  args: { ...failure, palette: 'light' },
};
export const LockedLight: Story = {
  name: '5분 잠금 · light',
  args: { ...locked, palette: 'light' },
};
export const SessionUnavailableLight: Story = {
  name: '상태 확인 실패 · light',
  args: { ...sessionUnavailable, palette: 'light' },
};
export const PasswordResetCompleteLight: Story = {
  name: '비밀번호 변경 뒤 · light',
  args: { routeStatus: mapLoginRouteStatus('success'), palette: 'light' },
};
export const ThrottledLight: Story = {
  name: '요청 반복 제한(429) · light',
  args: { ...throttled, palette: 'light' },
};
export const CapacityLight: Story = {
  name: '로그인 지연(503) · light',
  args: { ...capacity, palette: 'light' },
};
export const RestrictedUntilLight: Story = {
  name: '이용 제한 · 끝나는 시각 · light',
  args: { ...restrictedUntil, palette: 'light' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
