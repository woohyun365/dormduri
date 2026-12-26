import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { BackButton } from '../controls';

// The arrow before the title of a page with no page above it ('이전 화면으로' to a screen reader). It
// goes back when the page before is another page of this site, and home otherwise; samePlacePaths
// names the addresses that count as this place (the Legal screens pass both documents).
const inLightFrame: Decorator = (Story) => (
  <div data-palette="light" className="bg-layer-default p-gutter font-body text-fg-neutral">
    <div className="relative mx-auto flex max-w-reading items-start">
      <Story />
      <h1 className="text-title-1 font-bold">공지사항</h1>
    </div>
  </div>
);

const meta = {
  title: 'UI/BackButton',
  component: BackButton,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '윗 화면이 없는 화면의 제목 앞에 서는 뒤로 가기 화살표. xl부터 제목 왼쪽 여백에 서서 제목이 밀리지 않습니다. 바로 앞 기록이 이 사이트의 다른 화면이면 뒤로 가고, 처음 연 화면이거나 앞 기록이 같은 자리(samePlacePaths)면 홈으로 갑니다. 법적 문서 화면은 두 문서 주소를 같은 자리로 넘깁니다.',
      },
    },
  },
  decorators: [inLightFrame],
  args: { label: '이전 화면으로', className: '-mt-1 xl:-mt-0.5' },
} satisfies Meta<typeof BackButton>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };

export const LegalPlace: Story = {
  name: '법적 문서(같은 자리 두 주소)',
  args: { samePlacePaths: ['/terms', '/privacy'] },
};
