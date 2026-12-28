import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { inAuthRoot } from '../../__stories__/authRootDecorator';
import { DocumentBody } from '../DocumentBody';
import { tableSamples } from './tableSamples';

// The ways a published table reads, with made-up rows: names and values, rows under one name, a name with its fields,
// and a shape that stays a table. The documents themselves are in Legal/Page and Auth/Page/Signup.
const meta = {
  title: 'UI/Legal document',
  component: DocumentBody,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '게시된 법적 문서의 본문. 공개 화면(/privacy·/terms)과 가입·재동의 창이 함께 씁니다. 견본의 회사와 주소는 실제가 아닙니다.',
      },
    },
  },
  args: { blocks: tableSamples, place: 'page' },
  render: (args) => (
    <div className="mx-auto max-w-225 p-gutter">
      <h1 className="mb-8 text-title-1 font-bold">표가 읽히는 모양</h1>
      <DocumentBody {...args} />
    </div>
  ),
} satisfies Meta<typeof DocumentBody>;
export default meta;

type Story = StoryObj<typeof meta>;

export const TablesLight: Story = {
  name: '표 · 밝은 판',
  decorators: [inAuthRoot('light')],
};
export const TablesDark: Story = {
  name: '표 · 어두운 판',
  decorators: [inAuthRoot('dark')],
};
