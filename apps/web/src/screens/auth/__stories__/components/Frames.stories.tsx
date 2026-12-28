import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import { inlineLink, primaryButton } from '@/screens/ui/controls';
import { FormField, type AuthPalette } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { AuthColumnFrame } from '../../components/AuthColumnFrame';
import { AuthSplitFrame } from '../../components/AuthSplitFrame';
import { StepBar } from '../../components/StepBar';

// The auth frames with a sample column built from the product parts: H (split from lg, one column card
// from md on a screen at least 600px tall, the bare column below) with the step bar and the service notice,
// and A (one column with no card under the service's bar). The screens' own stories (Auth/Page) show their real columns.
function SampleColumn({ step }: { step?: boolean }) {
  const [email, setEmail] = useState('');
  return (
    <FormColumn
      title="화면 제목"
      description="화면을 설명하는 한 줄이에요."
      step={
        step ? (
          <StepBar
            index={2}
            labels={['이메일 인증', '약관 동의', '계정 정보', '학교 정보']}
            name="가입 단계"
          />
        ) : undefined
      }
      secondary={
        <a href="#sample" className={`${inlineLink} self-center text-body-sm`}>
          도움말
        </a>
      }
      invite={<p className="text-center text-fg-muted">다른 흐름으로 가는 안내 줄이에요.</p>}
    >
      <form className={formStack} onSubmit={(event) => event.preventDefault()}>
        <FormField
          label="이메일"
          type="email"
          placeholder="example@kangwon.ac.kr"
          autoComplete="username"
          value={email}
          onChange={setEmail}
        />
        <button type="submit" className={primaryButton}>
          계속하기
        </button>
      </form>
    </FormColumn>
  );
}

function FramePreview({ frame, palette }: { frame: 'split' | 'column'; palette: AuthPalette }) {
  return frame === 'split' ? (
    <AuthSplitFrame notice palette={palette}>
      <SampleColumn step />
    </AuthSplitFrame>
  ) : (
    <AuthColumnFrame palette={palette}>
      <SampleColumn />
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
          '인증 골격. 글자 H·A는 디자인 탐색 후보의 이름표로 확정 기록·계획과 같습니다. 화면 분할(H): 1024 이상은 왼쪽 form 열과 오른쪽 그림 면, 768~1023은 그림 없는 한 열 카드, 휴대폰 세로는 카드 없는 한 열(높이 600 미만이면 카드 없음, 1024 이상에서 높이 800 미만이면 여백 한 단계 줄임). 한 열(A): 서비스 상단 막대 아래 카드 없는 한 열. 열 안은 제품 부품으로 만든 견본입니다.',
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

export const SplitDark: Story = { name: '화면 분할(H) · dark' };
export const SplitLight: Story = { name: '화면 분할(H) · light', args: { palette: 'light' } };
export const ColumnDark: Story = { name: '한 열(A) · dark', args: { frame: 'column' } };
export const ColumnLight: Story = {
  name: '한 열(A) · light',
  args: { frame: 'column', palette: 'light' },
};
