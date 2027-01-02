import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { FormField, type AuthPalette } from '@/screens/ui/form';
import { formStack, pageTitleText } from '@/screens/ui/frame';
import { AuthColumnFrame } from '../../components/AuthColumnFrame';
import { AuthQuestion, questionAction, questionStack } from '../../components/AuthQuestion';
import { AuthSplitFrame } from '../../components/AuthSplitFrame';
import { StepBar } from '../../components/StepBar';

// The auth frames with a sample screen built from the product parts: H (split from lg, one column below it, with the
// picture as a band over the screens that have it) and A (one column with no card under the service's bar). The screens'
// own stories (Auth/Page) show their real columns.
function SampleField() {
  const [email, setEmail] = useState('');
  return (
    <FormField
      look="line"
      labelHidden
      label="이메일"
      type="email"
      placeholder="example@kangwon.ac.kr"
      autoComplete="username"
      value={email}
      onChange={setEmail}
    />
  );
}

function SampleQuestion() {
  return (
    <AuthQuestion
      title={['화면이 묻는', '한 가지예요']}
      sub="질문에 딸린 한 줄이에요."
      step={
        <StepBar
          index={2}
          labels={['이메일 인증', '약관 동의', '계정 정보', '학교 정보']}
          name="가입 단계"
        />
      }
      back={{ label: '이전', onClick: () => undefined }}
    >
      <form className={questionStack} onSubmit={(event) => event.preventDefault()}>
        <SampleField />
        <div {...questionAction}>
          <button type="submit" className={tallPrimaryButton}>
            다음
          </button>
        </div>
      </form>
    </AuthQuestion>
  );
}

function FramePreview({
  frame,
  palette,
  picture,
}: {
  frame: 'split' | 'column';
  palette: AuthPalette;
  picture?: boolean;
}) {
  return frame === 'split' ? (
    <AuthSplitFrame picture={picture} palette={palette}>
      <SampleQuestion />
    </AuthSplitFrame>
  ) : (
    <AuthColumnFrame palette={palette}>
      <h1 className={pageTitleText}>화면 제목</h1>
      <form className={formStack} onSubmit={(event) => event.preventDefault()}>
        <SampleField />
        <button type="submit" className={tallPrimaryButton}>
          다음
        </button>
      </form>
    </AuthColumnFrame>
  );
}

const meta = {
  title: 'Auth/Components/Frames',
  component: FramePreview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '인증 골격. 글자 H·A는 디자인 탐색 후보의 이름표로 확정 기록·계획과 같습니다. 떠 있는 판(H): 1024 이상은 화면 전체의 밤 그림 위 왼쪽에 질문의 판, 그보다 좁으면 카드 없는 한 열이고 그림이 있는 화면(로그인, 마침)은 위쪽 띠로 둡니다. 낮은 휴대폰에서는 그림이 먼저 줄어듭니다. 한 열(A): 서비스 상단 막대 아래 카드 없는 한 열. 열 안은 제품 부품으로 만든 견본입니다.',
      },
    },
  },
  args: { frame: 'split', palette: 'dark' },
  argTypes: {
    frame: { control: 'radio', options: ['split', 'column'] },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof FramePreview>;
export default meta;

type Story = StoryObj<typeof meta>;

export const SplitDark: Story = { name: '떠 있는 판(H) · dark' };
export const SplitLight: Story = { name: '떠 있는 판(H) · light', args: { palette: 'light' } };
export const SplitPicture: Story = {
  name: '떠 있는 판(H) · 그림 띠 · light',
  args: { palette: 'light', picture: true },
};
export const ColumnDark: Story = { name: '한 열(A) · dark', args: { frame: 'column' } };
export const ColumnLight: Story = {
  name: '한 열(A) · light',
  args: { frame: 'column', palette: 'light' },
};
