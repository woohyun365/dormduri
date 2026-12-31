import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CounterpartCardShell } from '../counterpart-card/CounterpartCardShell';
import { oldPart } from './oldPart';

const names = {
  neutral: '보통',
  sent: '보낸 요청',
  received: '받은 요청',
  terminal: '끝난 요청',
};

const meta = {
  title: 'Old/Parts/CounterpartCardShell',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/counterpart-card/CounterpartCardShell.tsx',
    pages: '매칭, 룸메이트',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Tones: Story = {
  name: '종류',
  render: () => (
    <div className="flex max-w-sm flex-col gap-3 p-5">
      {(['neutral', 'sent', 'received', 'terminal'] as const).map((tone) => (
        <CounterpartCardShell key={tone} tone={tone} labelledBy={`card-${tone}`}>
          <h2 id={`card-${tone}`} className="text-sm font-bold">
            {names[tone]}
          </h2>
        </CounterpartCardShell>
      ))}
    </div>
  ),
};
