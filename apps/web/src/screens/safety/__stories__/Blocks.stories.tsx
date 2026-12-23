import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { LoadState } from '@/screens/ui/model/loadState';
import { BlocksScreen, type BlocksNotice } from '../components/BlocksScreen';
import type { BlockPage, BlockRow } from '../model/safetyRows';
import { blocks } from './fixtures';

// The block list: one card per block (Owner OUX-Q18) that opens on when and why it was blocked and a part asking whether
// to unblock, its read states, more under the list and the unblocking flow.
const ready = (rows: readonly BlockRow[], hasMore = false): LoadState<BlockPage> => ({
  status: 'ready',
  value: { rows, hasMore },
});

const meta = {
  title: 'Safety/Page/Blocks',
  component: BlocksScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '차단 관리(`/account/blocks`). 신고·제재 기록과 따로 둔, 계속 관리하는 목록(OUX-Q6). 차단마다 따로 된 카드(OUX-Q18): 누르면 차단한 날·차단 이유와 해제를 묻는 칸이 열림(한 번에 하나). 더 이상 볼 수 없는 회원은 이름 없이 남김. 결과는 목록 위에 남김. 20개씩, 더 보기.',
      },
    },
  },
  args: { blocks: ready(blocks), unreadCount: 3, palette: 'dark' },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof BlocksScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const List: Story = { name: '목록' };
export const Asking: Story = { name: '펼침 · 해제 묻는 중', args: { opened: 'b3' } };
export const AskingNoReason: Story = {
  name: '펼침 · 이유 없음 · 볼 수 없는 회원',
  args: { opened: 'b1' },
};
export const Ending: Story = { name: '해제하는 중', args: { opened: 'b3', ending: 'b3' } };
export const Waiting: Story = {
  name: '다른 차단을 해제하는 중',
  args: { opened: 'b2', ending: 'b3' },
};
export const Unblocked: Story = {
  name: '해제한 뒤',
  args: {
    blocks: ready(blocks.filter((row) => row.id !== 'b3')),
    notice: { kind: 'unblocked', name: '조용한 룸메' },
  },
};
export const HasMore: Story = { name: '더 보기 있음', args: { blocks: ready(blocks, true) } };
export const LoadingMore: Story = {
  name: '더 불러오는 중',
  args: { blocks: ready(blocks, true), more: 'pending' },
};
export const MoreFailed: Story = {
  name: '더 불러오지 못함',
  args: { blocks: ready(blocks, true), more: 'failed' },
};
export const UnblockFailed: Story = {
  name: '해제 실패',
  args: { opened: 'b3', notice: { kind: 'network' } },
};
export const Empty: Story = { name: '빈 상태', args: { blocks: ready([]) } };
export const Loading: Story = { name: '불러오는 중', args: { blocks: { status: 'loading' } } };
export const Slow: Story = { name: '느린 연결', args: { blocks: { status: 'slow' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { blocks: { status: 'unavailable' } },
};

function UnblockFlowDemo(args: Parameters<typeof BlocksScreen>[0]) {
  const [value, setValue] = useState(blocks);
  const [opened, setOpened] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [notice, setNotice] = useState<BlocksNotice | null>(null);
  const [focus, setFocus] = useState<FocusRequest<'notice'> | null>(null);
  return (
    <BlocksScreen
      {...args}
      blocks={ready(value)}
      opened={opened}
      ending={ending}
      notice={notice}
      focus={focus}
      onOpen={(id) => {
        setNotice(null);
        setOpened(id);
      }}
      onClose={() => setOpened(null)}
      onConfirm={(id) => {
        setEnding(id);
        setTimeout(() => {
          const row = value.find((item) => item.id === id);
          setValue((current) => current.filter((item) => item.id !== id));
          setEnding(null);
          setOpened(null);
          setNotice({ kind: 'unblocked', name: row?.displayName ?? '더 이상 볼 수 없는 회원' });
          setFocus((current) => ({ target: 'notice', id: (current?.id ?? 0) + 1 }));
        }, 900);
      }}
    />
  );
}

export const UnblockFlow: Story = {
  name: '흐름 · 차단 해제',
  render: (args) => <UnblockFlowDemo {...args} />,
};
