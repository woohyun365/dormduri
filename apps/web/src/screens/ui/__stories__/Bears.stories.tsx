import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BearFace, SittingBear } from '../bear';
import { bearLabels, bearNames } from '../model/bears';
import { inAuthRoot } from './authRootDecorator';

/** The nine bears, each by its name: the face in its circle and the same bear sitting. */
function Bears() {
  return (
    <ul className="grid grid-cols-3 gap-6 text-center text-body-sm md:grid-cols-9">
      {bearNames.map((name) => (
        <li key={name} className="flex flex-col items-center gap-2">
          <BearFace bear={name} className="size-19" />
          <SittingBear bear={name} className="h-28 w-auto" />
          {bearLabels[name]}
        </li>
      ))}
    </ul>
  );
}

const meta = {
  title: 'UI/Bears',
  component: Bears,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '회원이 고르는 곰두리 아홉입니다(Owner 2027-01-01). 얼굴(`BearFace`)은 회원이 나오는 자리마다, 앉은 곰두리(`SittingBear`)는 방 그림 위에 씁니다. 둘 다 장식이라 화면 읽기 프로그램이 읽지 않습니다.',
      },
    },
  },
} satisfies Meta<typeof Bears>;
export default meta;

type Story = StoryObj<typeof meta>;

export const All: Story = { name: '아홉', decorators: [inAuthRoot('light', 'shell')] };
export const AllDark: Story = { name: '아홉 · dark', decorators: [inAuthRoot('dark', 'shell')] };
