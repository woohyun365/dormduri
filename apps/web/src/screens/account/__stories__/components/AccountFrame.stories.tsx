import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { tallPrimaryButton } from '@/screens/ui/controls';
import type { AuthPalette } from '@/screens/ui/form';
import { AccountFrame, accountForm } from '../../components/AccountFrame';

// The settings' frame with a sample form built from the product parts: the bar on top, the settings' menu left of the
// page from lg, and the way up to the hub's list below lg.
function FramePreview({ palette }: { palette: AuthPalette }) {
  return (
    <AccountFrame
      current="password"
      title="화면 제목"
      description="화면을 설명하는 한 줄이에요."
      palette={palette}
    >
      <div className={accountForm}>
        <button type="button" className={tallPrimaryButton}>
          계속하기
        </button>
      </div>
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
          '설정 화면의 틀. 1024 이상에서는 왼쪽에 설정 메뉴가 서고 메뉴와 제목의 자리가 화면마다 같습니다. 그보다 좁으면 메뉴 없이 제목 위의 경로가 설정 목록으로 갑니다. 안은 제품 부품으로 만든 견본입니다.',
      },
    },
  },
  args: { palette: 'dark' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof FramePreview>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
