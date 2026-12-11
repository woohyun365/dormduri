import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  controlButton,
  dangerButton,
  inlineLink,
  primaryButton,
  quietButton,
  secondaryButton,
} from '../controls';
import { inAuthRoot } from './authRootDecorator';

// The two button looks the not-found and Legal screens share, on the light palette both use. A shared
// part has no feature frame to borrow, so the decorator gives the frame's palette and layer classes.
const inLightFrame: Decorator = (Story) => (
  <div data-palette="light" className="bg-layer-default p-gutter font-body text-fg-neutral">
    <Story />
  </div>
);

function ButtonSamples() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a href="#sample" className={controlButton}>
        주 단추
      </a>
      <button type="button" className={controlButton}>
        주 단추(button)
      </button>
      <a href="#sample" className={quietButton}>
        조용한 단추
      </a>
    </div>
  );
}

const meta = {
  title: 'UI/Buttons',
  component: ButtonSamples,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '404·법적 문서 화면이 함께 쓰는 단추 모양: 모서리가 작은 control 반경에 brand 채움이 없습니다. 주 단추는 중립 테두리, 조용한 단추는 글자이고 hover에 밑줄이 생깁니다. 크기는 주 행동 목표 크기 이상입니다.',
      },
    },
  },
  decorators: [inLightFrame],
} satisfies Meta<typeof ButtonSamples>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };

// The auth and account forms' looks, on their root in both palettes: the primary action (and off while a
// request runs or the account is locked), another way on, an action that cannot be undone, a link in a sentence.
function FormButtonSamples() {
  return (
    <div className="flex max-w-110 flex-col gap-3">
      <button type="button" className={primaryButton}>
        로그인
      </button>
      <button type="button" className={primaryButton} disabled>
        계정 잠금 중 · 남은 시간 4:32
      </button>
      <a href="#sample" className={`${secondaryButton} w-full`}>
        학교 이메일로 시작하기
      </a>
      <button type="button" className={dangerButton}>
        탈퇴하기
      </button>
      <p className="text-body-sm">
        현재 비밀번호가 기억나지 않나요?{' '}
        <a href="#sample" className={inlineLink}>
          비밀번호 재설정
        </a>
      </p>
    </div>
  );
}

export const FormDark: Story = {
  name: '인증·계정 form · 어두운 판',
  render: () => <FormButtonSamples />,
  decorators: [inAuthRoot('dark')],
};

export const FormLight: Story = {
  name: '인증·계정 form · 밝은 판',
  render: () => <FormButtonSamples />,
  decorators: [inAuthRoot('light')],
};
