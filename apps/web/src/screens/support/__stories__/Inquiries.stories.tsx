import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import '@/styles/authFont';
import type { LoadState } from '@/screens/ui/model/loadState';
import { InquiriesScreen, InquiryUnchosen, type MoreRead } from '../components/InquiriesScreen';
import type { InquiryPage } from '../model/supportRows';
import { inquiries, manyInquiries, moreInquiries, olderInquiry } from './fixtures';

// The member's inquiries, their read states and loading more.
const meta = {
  title: 'Support/Page/Inquiries',
  component: InquiriesScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '내 문의(`/support/inquiries`). 최신순과 상태, 20개씩 아래 더 보기. 행은 문의 상세로. 다음 쪽을 불러오면 새로 온 첫 행으로 초점이 감. 1024px부터는 왼쪽에 목록, 오른쪽에 아직 고른 문의가 없다는 상자. 고를 문의가 없으면(읽는 중, 못 읽음, 빔) 한 칸.',
      },
    },
  },
  args: {
    inquiries: { status: 'ready', value: { rows: inquiries, hasMore: true } },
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

export const List: Story = { name: '목록' };
export const OlderSubject: Story = {
  name: '옛 긴 제목',
  args: {
    inquiries: {
      status: 'ready',
      value: {
        rows: [{ ...inquiries[0]!, id: 't-108', subject: olderInquiry.subject }, ...inquiries],
        hasMore: false,
      },
    },
  },
};
export const Many: Story = {
  name: '목록 · 길게 쌓임',
  args: { inquiries: { status: 'ready', value: { rows: manyInquiries, hasMore: true } } },
};
export const LoadingMore: Story = { name: '더 불러오는 중', args: { more: 'pending' } };
export const MoreFailed: Story = { name: '더 불러오지 못함', args: { more: 'failed' } };
export const Empty: Story = {
  name: '빈 상태',
  args: { inquiries: { status: 'ready', value: { rows: [], hasMore: false } } },
};
export const Loading: Story = { name: '불러오는 중', args: { inquiries: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { inquiries: { status: 'unavailable' } },
};
export const LastValueUnavailable: Story = {
  name: '다시 읽지 못함(앞에 읽은 목록)',
  args: { inquiries: { status: 'ready', value: { rows: inquiries, hasMore: true }, failed: true } },
};
export const LastValueRetrying: Story = {
  name: '앞에 읽은 목록이 있고 다시 불러오는 중',
  args: {
    inquiries: {
      status: 'ready',
      value: { rows: inquiries, hasMore: true },
      failed: true,
      retrying: true,
    },
  },
};

function MoreFlowDemo(args: Parameters<typeof InquiriesScreen>[0]) {
  const [page, setPage] = useState<LoadState<InquiryPage>>({
    status: 'ready',
    value: { rows: inquiries, hasMore: true },
  });
  const [more, setMore] = useState<MoreRead>('idle');
  return (
    <InquiriesScreen
      {...args}
      inquiries={page}
      more={more}
      onMore={() => {
        setMore('pending');
        setTimeout(() => {
          setPage({ status: 'ready', value: { rows: moreInquiries, hasMore: false } });
          setMore('idle');
        }, 900);
      }}
    />
  );
}

export const MoreFlow: Story = {
  name: '흐름 · 더 보기',
  render: (args) => <MoreFlowDemo {...args} />,
};
