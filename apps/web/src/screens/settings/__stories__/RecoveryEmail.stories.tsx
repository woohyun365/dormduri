import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import '@/styles/authFont';
import { initialEmailCodeState, type EmailCodeState } from '@/screens/ui/model/emailCode';
import { RecoveryEmailScreen } from '../components/RecoveryEmailScreen';
import { recoveryEmailCopy } from '../model/settingsCopy';

// The optional recovery address (/settings/recovery-email): the whole address everywhere, and the change and delete ways
// on.
const codeAsked: EmailCodeState = {
  ...initialEmailCodeState,
  phase: 'code',
  requestedEmail: 'roommate@gmail.com',
  codeSecondsLeft: 581,
  requestWaitSeconds: 11,
};

const meta = {
  title: 'Settings/Page/Recovery Email',
  component: RecoveryEmailScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '복구 이메일(`/settings/recovery-email`). 학교 메일이 아닌 주소와 그 아래 선택 동의(항목·목적·보유 기간)를 받습니다. 동의를 체크하기 전에는 단추가 회색으로 꺼져 있고 안내 글은 없으며, 이유는 화면 읽기 프로그램에만 말합니다. 그 주소로 보낸 인증 코드를 확인해 등록합니다. 주소는 어디서나 가리지 않습니다. 등록한 뒤 다른 주소로 바꾸기는 지금 주소 아래 새 주소만 받고(동의는 다시 묻지 않음) 새 주소로 보낸 코드가 맞을 때 바꿉니다. 지우기는 창으로 한 번 묻고 빈 form으로 돌아갑니다. 복구 이메일은 이메일 찾기에만 씁니다.',
      },
    },
  },
  args: {
    view: { step: 'request', code: initialEmailCodeState, email: '', consent: false },
    unreadCount: 3,
    palette: 'dark',
    onEmailChange: fn(),
    onConsentChange: fn(),
    onRequestCode: fn(),
    onVerifyCode: fn(),
    onCodeChange: fn(),
    onReenterEmail: fn(),
    onChangeAddress: fn(),
    onCancelChange: fn(),
    onDelete: fn(),
    onConfirmDelete: fn(),
    onCancelDelete: fn(),
    onRetry: fn(),
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof RecoveryEmailScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const idle = initialEmailCodeState;
const typed = {
  step: 'request',
  code: idle,
  email: 'roommate@gmail.com',
  consent: true,
} as const;

export const Empty: Story = { name: '빈 칸' };
export const EmptyLight: Story = { name: '빈 칸 · light', args: { palette: 'light' } };
export const Typed: Story = { name: '입력하고 동의함', args: { view: typed } };
export const SchoolAddress: Story = {
  name: '학교 메일을 적음',
  args: {
    view: {
      ...typed,
      email: 'student@kangwon.ac.kr',
      code: { ...idle, emailError: recoveryEmailCopy.errors.school },
    },
  },
};
export const InUse: Story = {
  name: '다른 계정이 쓰는 주소',
  args: { view: { ...typed, code: { ...idle, emailError: recoveryEmailCopy.errors.inUse } } },
};
export const ConsentMissing: Story = {
  name: '동의 없이 누름',
  args: { view: { ...typed, consent: false } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: recoveryEmailCopy.request }));
    await expect(canvas.getByRole('checkbox')).toHaveFocus();
    await expect(args.onRequestCode).not.toHaveBeenCalled();
  },
};
export const DeletedMeanwhile: Story = {
  name: '바꾸는 사이 지워짐',
  args: { view: { ...typed, consent: false, goneMeanwhile: true } },
};
export const Requesting: Story = {
  name: '코드 보내는 중',
  args: { view: { ...typed, code: { ...idle, requesting: true } } },
};
export const RequestFailed: Story = {
  name: '코드 보내지 못함',
  args: { view: { ...typed, code: { ...idle, notice: 'request-server' } } },
};
export const RequestWait: Story = {
  name: '요청이 너무 많음',
  args: {
    view: { ...typed, code: { ...idle, notice: 'request-wait', requestWaitSeconds: 272 } },
  },
};
export const Loading: Story = {
  name: '불러오는 중',
  args: { view: { step: 'load', phase: 'loading' } },
};
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { view: { step: 'load', phase: 'unavailable' } },
};
export const Code: Story = { name: '코드 입력', args: { view: { step: 'code', code: codeAsked } } };
export const CodeChecking: Story = {
  name: '코드 확인 중',
  args: { view: { step: 'code', code: { ...codeAsked, code: '123456', verifying: true } } },
};
export const Saved: Story = {
  name: '등록함',
  args: { view: { step: 'registered', address: 'roommate@gmail.com', saved: true } },
};
export const Registered: Story = {
  name: '등록됨',
  args: { view: { step: 'registered', address: 'roommate@gmail.com' } },
};
export const RegisteredLight: Story = {
  name: '등록됨 · light',
  args: { view: { step: 'registered', address: 'roommate@gmail.com' }, palette: 'light' },
};
export const ConfirmDelete: Story = {
  name: '지울지 묻는 중',
  args: { view: { step: 'registered', address: 'roommate@gmail.com', confirmDelete: true } },
};
export const Deleting: Story = {
  name: '지우는 중',
  args: {
    view: {
      step: 'registered',
      address: 'roommate@gmail.com',
      confirmDelete: true,
      deleting: true,
    },
  },
};
export const DeleteFailed: Story = {
  name: '지우지 못함',
  args: {
    view: {
      step: 'registered',
      address: 'roommate@gmail.com',
      deleteFailed: true,
    },
  },
};
export const Deleted: Story = {
  name: '지움',
  args: { view: { step: 'request', code: idle, email: '', consent: false, deleted: true } },
};

const replacing = {
  step: 'request',
  code: idle,
  email: '',
  consent: false,
  replacing: 'roommate@gmail.com',
} as const;
export const Replace: Story = { name: '바꾸기 · 새 주소 칸', args: { view: replacing } };
export const ReplaceTyped: Story = {
  name: '바꾸기 · 새 주소 입력함',
  args: { view: { ...replacing, email: 'roommate@naver.com' } },
};
export const ReplaceTypedLight: Story = {
  name: '바꾸기 · 새 주소 입력함 · light',
  args: { view: { ...replacing, email: 'roommate@naver.com' }, palette: 'light' },
};
export const ReplaceSchool: Story = {
  name: '바꾸기 · 학교 메일을 적음',
  args: {
    view: {
      ...replacing,
      email: 'student@kangwon.ac.kr',
      code: { ...idle, emailError: recoveryEmailCopy.errors.school },
    },
  },
};
export const ReplaceCode: Story = {
  name: '바꾸기 · 코드 입력',
  args: {
    view: {
      step: 'code',
      replacing: true,
      code: { ...codeAsked, requestedEmail: 'roommate@naver.com' },
    },
  },
};
export const Replaced: Story = {
  name: '바꿈',
  args: { view: { step: 'registered', address: 'roommate@naver.com', saved: true } },
};
