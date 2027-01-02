import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { screen, userEvent } from 'storybook/test';
import '@/styles/authFont';
import { RecordsScreen, RecordUnchosen } from '../components/RecordsScreen';
import { everyRecord, type RecordFilter } from '../model/recordFilter';
import type { MoreRead, SafetyRecords } from '../model/safetyRows';
import { manyFirst, manyNext, records, recordsOf, recordsWithTakenBack } from './fixtures';

// The record as its two groups under the tabs and the years (Owner 2027-01-01), every row opening its own page (OUX-Q25,
// OUX-Q27), and its read states. The address picks the tab and the year, so a tab pressed here stays as it is.
const meta = {
  title: 'Safety/Page/Records',
  component: RecordsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "신고·제재 기록(`/account/records`). '진행 중'(진행 중인 조치, 처리 중인 신고)과 '완료'(새것부터 20개씩) 두 묶음. 행이 없는 묶음은 이름도 없음. 위의 탭(전체·신고·제재)과 연도가 두 묶음에 함께 걸리고 주소에 남음. 연도는 기록이 두 해 이상일 때만 있고, 휴대전화는 가운데 창, 768px부터 단추 아래 목록. 행을 누르면 그 신고·조치 상세로 감. 1024px부터는 왼쪽에 목록, 오른쪽에 아직 고른 기록이 없다는 상자. 고를 기록이 없으면(읽는 중, 못 읽음, 빔) 한 칸.",
      },
    },
  },
  args: {
    records: { status: 'ready', value: records },
    unreadCount: 3,
    palette: 'dark',
    children: <RecordUnchosen />,
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
    children: { control: false },
  },
} satisfies Meta<typeof RecordsScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const ready = (value: SafetyRecords) => ({ status: 'ready', value }) as const;
/** The page of an address with this tab and year. */
const picked = (pick: Partial<RecordFilter>) => {
  const filter = { ...everyRecord, ...pick };
  return { filter, records: ready(recordsOf(filter)) };
};

export const Default: Story = { name: '진행 중 · 완료' };
export const Reports: Story = { name: '신고 탭', args: picked({ kind: 'reports' }) };
export const Measures: Story = { name: '제재 탭', args: picked({ kind: 'measures' }) };
export const OneYear: Story = { name: '한 해만', args: picked({ year: 2026 }) };
export const EmptyTab: Story = {
  name: '기록이 없는 탭',
  args: picked({ kind: 'measures', year: 2025 }),
};
export const SingleYear: Story = {
  name: '기록이 한 해뿐',
  args: { records: ready({ ...records, years: [2027] }) },
};
export const NothingOpen: Story = {
  name: '진행 중인 것 없음',
  args: { records: ready({ ...records, open: [] }) },
};
export const OpenOnly: Story = {
  name: '완료된 것 없음',
  args: { records: ready({ ...records, years: [2027], ended: { rows: [], hasMore: false } }) },
};
export const TakenBack: Story = {
  name: '취소·바뀐 조치',
  args: { records: ready(recordsWithTakenBack) },
};
export const Empty: Story = {
  name: '빈 상태',
  args: {
    records: ready({ ...records, years: [], open: [], ended: { rows: [], hasMore: false } }),
  },
};
export const Loading: Story = { name: '불러오는 중', args: { records: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { records: { status: 'unavailable' } },
};
export const TabUnavailable: Story = {
  name: '고른 탭을 못 불러옴',
  args: {
    filter: { kind: 'reports', year: 2026 },
    records: { status: 'unavailable' },
  },
};

const many = (more: MoreRead) => ({
  records: ready({ ...records, open: [], ended: { rows: manyFirst, hasMore: true } }),
  more,
});
export const Many: Story = { name: '기록 많음', args: many('idle') };
export const LoadingMore: Story = { name: '더 불러오는 중', args: many('pending') };
export const MoreFailed: Story = { name: '더 불러오지 못함', args: many('failed') };

// The years: a window on a phone, a list under the button from 768px.
function YearsDemo(args: Parameters<typeof RecordsScreen>[0]) {
  const [year, setYear] = useState<number | null>(null);
  return <RecordsScreen {...args} {...picked({ year })} onPickYear={setYear} />;
}
export const Years: Story = {
  name: '연도 고르기',
  render: (args) => <YearsDemo {...args} />,
  play: async () => {
    await userEvent.click(await screen.findByRole('combobox', { name: '기간' }));
  },
};

// Many: the first twenty, then the rest under '더 보기'.
function MoreDemo(args: Parameters<typeof RecordsScreen>[0]) {
  const [rows, setRows] = useState(manyFirst);
  const [more, setMore] = useState<MoreRead>('idle');
  const hasMore = rows.length < manyFirst.length + manyNext.length;
  return (
    <RecordsScreen
      {...args}
      records={ready({ ...records, open: [], ended: { rows, hasMore } })}
      more={more}
      onMore={() => {
        setMore('pending');
        setTimeout(() => {
          setRows((current) => [...current, ...manyNext]);
          setMore('idle');
        }, 900);
      }}
    />
  );
}
export const MoreFlow: Story = {
  name: '흐름 · 더 보기',
  render: (args) => <MoreDemo {...args} />,
};
