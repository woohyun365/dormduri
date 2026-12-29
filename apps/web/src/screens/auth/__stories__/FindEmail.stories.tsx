import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { FindEmailScreen } from '../components/FindEmailScreen';

// The email finding (/find-email): the code steps as at the password reset, frame H as the login.
const asked: EmailCodeState = {
  ...initialEmailCodeState,
  phase: 'code',
  requestedEmail: 'roommate@gmail.com',
  codeSecondsLeft: 581,
  requestWaitSeconds: 11,
};

const meta = {
  title: 'Auth/Page/Find Email',
  component: FindEmailScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '이메일 찾기(`/find-email`, 로그인 안 함). 비밀번호 찾기와 같은 단계로, 복구 이메일을 받아 인증 코드를 보내고 코드가 맞으면 화면에 로그인 이메일과 로그인하기를 둡니다. 코드 요청은 등록된 주소든 아니든 같은 답이라 계정이 있는지 드러내지 않습니다. 복구 이메일이 없으면 FAQ로 안내합니다.',
      },
    },
  },
  args: {
    email: '',
    code: initialEmailCodeState,
    found: null,
    onToLogin: fn(),
    onEmailChange: fn(),
    onRequestCode: fn(),
    onVerifyCode: fn(),
    onCodeChange: fn(),
    onReenterEmail: fn(),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof FindEmailScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = { name: '빈 칸' };
export const EmptyLight: Story = { name: '빈 칸 · light', args: { palette: 'light' } };
export const FormatError: Story = {
  name: '형식 오류',
  args: {
    email: 'roommate@',
    code: { ...initialEmailCodeState, emailError: '이메일 주소 형식을 확인해 주세요.' },
  },
};
export const Requesting: Story = {
  name: '코드 요청 중',
  args: { email: 'roommate@gmail.com', code: { ...initialEmailCodeState, requesting: true } },
};
export const RequestFailed: Story = {
  name: '코드 보내지 못함',
  args: {
    email: 'roommate@gmail.com',
    code: { ...initialEmailCodeState, notice: 'request-server' },
  },
};
export const RequestWait: Story = {
  name: '요청이 너무 많음',
  args: {
    email: 'roommate@gmail.com',
    code: { ...initialEmailCodeState, notice: 'request-wait', requestWaitSeconds: 272 },
  },
};
export const Code: Story = {
  name: '코드 입력',
  args: { email: 'roommate@gmail.com', code: asked },
};
export const CodeLight: Story = {
  name: '코드 입력 · light',
  args: { email: 'roommate@gmail.com', code: asked, palette: 'light' },
};
export const CodeHelp: Story = {
  name: '코드 입력 · 메일 도움 열림',
  args: { email: 'roommate@gmail.com', code: asked, helpOpen: true },
};
export const CodeInvalid: Story = {
  name: '코드 틀림',
  args: {
    email: 'roommate@gmail.com',
    code: { ...asked, code: '123456', codeError: '인증 코드가 올바르지 않습니다.' },
  },
};
export const Found: Story = {
  name: '찾음',
  args: { email: 'roommate@gmail.com', code: asked, found: 'student@kangwon.ac.kr' },
};
export const FoundLight: Story = {
  name: '찾음 · light',
  args: {
    email: 'roommate@gmail.com',
    code: asked,
    found: 'student@kangwon.ac.kr',
    palette: 'light',
  },
};
export const FoundLong: Story = {
  name: '찾음 · 긴 이메일',
  args: {
    email: 'roommate@gmail.com',
    code: asked,
    found: 'very.long.student.name2026@kangwon.ac.kr',
  },
};
