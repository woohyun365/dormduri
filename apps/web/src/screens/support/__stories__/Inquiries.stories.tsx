import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import { usePicking } from '@/hooks/usePicking';
import { InquiriesScreen, InquiryUnchosen, type MoreRead } from '../components/InquiriesScreen';
import { grouped, inquiries, manyInquiries, moreInquiries, olderInquiry } from './fixtures';
import { picking } from './picking';

// The member's inquiries, their read states, loading more and picking closed ones to delete.
const meta = {
  title: 'Support/Page/Inquiries',
  component: InquiriesScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '내 문의(`/support/inquiries`). 진행 중은 상태와 함께, 닫힌 문의는 상태 없이, 묶음마다 최신순이고 20개씩 아래 더 보기. 빈 묶음은 이름도 없음. 닫힌 문의 오른쪽의 지우기를 누르면 줄마다 체크 칸이 나오고, 아래 단추로 한 번 묻고 지움. 행은 문의 상세로. 다음 쪽을 불러오면 새로 온 첫 행으로 초점이 감. 1024px부터는 왼쪽에 목록, 오른쪽에 아직 고른 문의가 없다는 상자. 고를 문의가 없으면(읽는 중, 못 읽음, 빔) 한 칸.',
      },
    },
  },
  args: {
    inquiries: { status: 'ready', value: grouped(inquiries) },
    picking: picking(null),
    unreadCount: 3,
    palette: 'dark',
    children: <InquiryUnchosen />,
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
    children: { control: false },
  },
} satisfies Meta<typeof InquiriesScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const more = { status: 'ready', value: grouped(inquiries, true) } as const;

export const List: Story = { name: '목록' };
export const OlderSubject: Story = {
  name: '옛 긴 제목',
  args: {
    inquiries: {
      status: 'ready',
      value: grouped([
        { ...inquiries[0]!, id: 't-108', subject: olderInquiry.subject },
        ...inquiries,
      ]),
    },
  },
};
export const Many: Story = {
  name: '목록 · 길게 쌓임',
  args: { inquiries: { status: 'ready', value: grouped(manyInquiries, true) } },
};
export const LoadingMore: Story = {
  name: '더 불러오는 중',
  args: { inquiries: more, more: { active: 'idle', closed: 'pending' } },
};
export const MoreFailed: Story = {
  name: '더 불러오지 못함',
  args: { inquiries: more, more: { active: 'idle', closed: 'failed' } },
};
export const Empty: Story = {
  name: '빈 상태',
  args: { inquiries: { status: 'ready', value: grouped([]) } },
};
export const Loading: Story = { name: '불러오는 중', args: { inquiries: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { inquiries: { status: 'unavailable' } },
};
export const LastValueUnavailable: Story = {
  name: '다시 읽지 못함(앞에 읽은 목록)',
  args: { inquiries: { status: 'ready', value: grouped(inquiries, true), failed: true } },
};
export const LastValueRetrying: Story = {
  name: '앞에 읽은 목록이 있고 다시 불러오는 중',
  args: {
    inquiries: {
      status: 'ready',
      value: grouped(inquiries, true),
      failed: true,
      retrying: true,
    },
  },
};

export const ActiveOnly: Story = {
  name: '진행 중만',
  args: { inquiries: { status: 'ready', value: grouped(inquiries.slice(0, 2)) } },
};
export const ClosedOnly: Story = {
  name: '닫힌 문의만',
  args: { inquiries: { status: 'ready', value: grouped(inquiries.slice(2)) } },
};
export const PickingNone: Story = {
  name: '지우기 · 아직 고르지 않음',
  args: { picking: picking([]) },
};
export const PickingSome: Story = {
  name: '지우기 · 둘을 고름',
  args: { picking: picking(['t-090', 't-071']) },
};
export const PickingAll: Story = {
  name: '지우기 · 모두 고름',
  args: { picking: picking(['t-090', 't-088', 't-071']) },
};
export const PickingMany: Story = {
  name: '지우기 · 길게 쌓임',
  args: {
    // Most are closed, as on a long list. axe reads what the held button covers in part as a target too small to press, so
    // the rows are ones that it covers whole in the window the check uses.
    inquiries: {
      status: 'ready',
      value: grouped(
        manyInquiries.filter(({ status }, at) => at < 2 || status === 'CLOSED'),
        true,
      ),
    },
    picking: picking(['many-2', 'many-4']),
  },
};
export const PickingAsks: Story = {
  name: '지우기 · 확인 창',
  args: { picking: picking(['t-090', 't-071'], 'asking') },
};
export const PickingRuns: Story = {
  name: '지우기 · 지우는 중',
  args: { picking: picking(['t-090', 't-071'], 'running') },
};
export const PickingFailed: Story = {
  name: '지우기 · 지우지 못함',
  args: { picking: picking(['t-090', 't-071'], 'unreached') },
};

// The flow: the story keeps the state the controller would, and a wait stands for the service's answer.
function ListFlow(args: Parameters<typeof InquiriesScreen>[0]) {
  const [rows, setRows] = useState(inquiries);
  const [hasMore, setHasMore] = useState(true);
  const [closed, setClosed] = useState<MoreRead>('idle');
  const value = grouped(rows, hasMore);
  const picks = usePicking(
    value.closed.rows.map(({ id }) => id),
    async (ids) => {
      await new Promise((done) => setTimeout(done, 900));
      setRows((current) => current.filter(({ id }) => !ids.includes(id)));
      return 'done';
    },
  );
  return (
    <InquiriesScreen
      {...args}
      inquiries={{ status: 'ready', value }}
      more={{ active: 'idle', closed }}
      picking={picks}
      onMore={() => {
        setClosed('pending');
        setTimeout(() => {
          setRows((current) => [...current, ...moreInquiries]);
          setHasMore(false);
          setClosed('idle');
        }, 900);
      }}
    />
  );
}

export const Flow: Story = {
  name: '흐름 · 더 보기와 지우기',
  render: (args) => <ListFlow {...args} />,
};
