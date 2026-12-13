import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { PasswordChangeScreen } from '../components/PasswordChangeScreen';
import { passwordChangeCopy } from '../model/passwordChangeCopy';

const typed = {
  currentPassword: 'current-password-1',
  password: 'new-password-2',
  passwordConfirm: 'new-password-2',
};
const empty = { currentPassword: '', password: '', passwordConfirm: '' };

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
        component: `비밀번호 변경(\`/account/password\`, 골격 K). 현재 비밀번호와 새 비밀번호 두 번, 그 아래 조건 목록입니다. 현재 비밀번호가 틀리면 그 칸에만 알리고 잠그거나 로그아웃하지 않습니다. 로그인이 끝났으면 "${passwordChangeCopy.reauthenticate}"를 주 단추 바로 위에 두고 단추가 다시 로그인이 됩니다(Owner 2026-12-09). 현재 비밀번호를 모르면 로그아웃하고 비밀번호 재설정으로 갑니다. 1024px 이상은 왼쪽에 계정 메뉴, 그보다 좁으면 돌아가기를 둡니다.`,
      },
    },
  },
  args: {
    email: 'student@kangwon.ac.kr',
    values: empty,
    errors: {},
    result: null,
    submit: 'idle',
    reauthenticate: null,
    forgot: 'idle',
    focus: null,
    onChange: fn(),
    onSubmit: fn(),
    onForgot: fn(),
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
export const ForgotFailed: Story = { name: '재설정 로그아웃 실패', args: { forgot: 'failed' } };
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
