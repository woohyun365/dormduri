import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { BearFace } from '../bear';
import { authRootProps, type AuthPalette } from '../form';
import { PanelSection, PlainList, PlainRow } from '../list';

// The panels of the pages of the tabs: rows on a panel, a panel of its own and the one that is picked.
function Panels({ palette }: { palette: AuthPalette }) {
  const { className, ...root } = authRootProps(palette, 'shell');
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col gap-5.5 px-5 py-6`}>
      <PanelSection id="panel-rows" title="판 안의 줄">
        <PlainList>
          <PlainRow
            size="panel"
            label="설명이 있는 줄"
            note={<span className="font-semibold text-fg-positive">지금 상태</span>}
            href="/"
          />
          <PlainRow size="panel" label="여는 줄" value="값" valueTone="quiet" href="/" />
          <PlainRow
            size="panel"
            label="이름과 값이 긴 줄"
            value="줄 하나에 들어가지 않는 긴 값은 먼저 접힙니다"
            valueTone="quiet"
            href="/"
          />
          <PlainRow size="panel" label="값만 있는 줄" value="확인함" valueTone="quiet" />
          <PlainRow size="panel" label="되돌릴 수 없는 일" tone="danger" href="/" />
        </PlainList>
      </PanelSection>
      <section aria-label="얼굴이 있는 판" className="flex items-center gap-3 panel-surface p-5">
        <BearFace bear="glasses" className="size-12" />
        <div className="flex-1">
          <p className="font-semibold">이름</p>
          <p className="text-body-sm text-fg-quiet">짧은 설명</p>
        </div>
        <button
          type="button"
          className="inline-flex min-h-target-primary items-center rounded-action bg-control-fill px-4 text-body-sm font-bold focus-visible:focus-ring"
        >
          판 안의 단추
        </button>
      </section>
      <p className="panel-surface p-5 font-semibold text-fg-brand picked-panel">고른 판</p>
    </div>
  );
}

const meta = {
  title: 'UI/Panels',
  component: Panels,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '탭 화면의 옅은 바탕에 서는 판입니다(Owner 2027-01-02). 면, 모서리, 그림자는 `panel-surface` 하나입니다. 어두운 화면에서는 면이 바탕보다 밝고 위쪽이 더 밝으며 가장자리가 빛납니다(Owner 2027-01-03). 판 안의 회색 단추와 가는 선, 흐린 글자도 함께 밝아집니다.',
      },
    },
  },
  args: { palette: 'light' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof Panels>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Light: Story = { name: '판' };
export const Dark: Story = { name: '판 · dark', args: { palette: 'dark' } };
