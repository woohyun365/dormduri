import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { primaryButton } from '@/screens/ui/controls';
import type { AuthPalette } from '@/screens/ui/form';
import { FormColumn } from '@/screens/ui/frame';
import { AccountFrame } from '../../components/AccountFrame';

// Frame K with a sample column built from the product parts: the bar on top, the card under it (frame A's),
// the back control above the card. The account menu beside the card from lg comes with the account screens.
function FramePreview({ palette, back }: { palette: AuthPalette; back: boolean }) {
  return (
    <AccountFrame palette={palette} back={back}>
      <FormColumn title="화면 제목" description="화면을 설명하는 한 줄이에요.">
        <button type="button" className={primaryButton}>
          계속하기
        </button>
      </FormColumn>
    </AccountFrame>
  );
}

const meta = {
  title: 'Account/Components/Account Frame',
  component: FramePreview,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '계정 골격 K. 로그인 뒤 상단 막대 아래 화면 카드(골격 A의 카드, 높이 600 미만이면 카드 없음). 계정 메뉴가 있으면 1024 이상에서 카드 왼쪽에 서고 그보다 좁으면 돌아가기가 그 자리입니다. 열 안은 제품 부품으로 만든 견본입니다.',
      },
    },
  },
  args: { palette: 'dark', back: false },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof FramePreview>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Back: Story = { name: '돌아가기 · dark', args: { back: true } };
