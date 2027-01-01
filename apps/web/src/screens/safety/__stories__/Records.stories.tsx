import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, screen, userEvent } from 'storybook/test';
import '@/styles/authFont';
import { RecordsScreen, RecordUnchosen } from '../components/RecordsScreen';
import type { MoreRead, SafetyRecords, SeasonRecords } from '../model/safetyRows';
import {
  currentSeason,
  manyFirst,
  manyNext,
  noSeason,
  pastEnded,
  pastSeason,
  records,
  recordsWithTakenBack,
} from './fixtures';

// The record with what is still going on on top and the ended records folded by season
// (Owner OUX-Q26), every row opening its own page (OUX-Q25, OUX-Q27), and its read states. A season's list is read
// when its line opens, twenty at a time.
const meta = {
  title: 'Safety/Page/Records',
  component: RecordsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '신고·제재 기록(`/account/records`). 위에 진행 중인 조치와 처리 중인 신고, 아래 지난 기록을 시즌별로 접음(줄마다 신고·조치 수). 시즌을 펼치면 그 시즌 목록을 20개씩 읽음. 행을 누르면 그 신고·조치 상세로 감. 1024px부터는 왼쪽에 목록, 오른쪽에 아직 고른 기록이 없다는 상자. 고를 기록이 없으면(읽는 중, 못 읽음, 빔) 한 칸.',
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
const withCurrent = (season: Partial<SeasonRecords>) =>
  ready({ ...records, seasons: [{ ...currentSeason, ...season }, pastSeason, noSeason] });

// A season's line starts folded, so a story of its list opens it.
const openSeason = (name: RegExp) => async () => {
  await userEvent.click(await screen.findByRole('button', { name }));
};
const openCurrent = openSeason(/2027학년도 1학기 시즌/);

export const Default: Story = { name: '진행 중 · 지난 기록' };
export const NothingOpen: Story = {
  name: '진행 중인 것 없음',
  args: { records: ready({ ...records, activeMeasures: [], openReports: [] }) },
};
export const TakenBack: Story = {
  name: '취소·바뀐 조치',
  args: { records: ready(recordsWithTakenBack) },
};
export const OpenOnly: Story = {
  name: '지난 기록 없음',
  args: { records: ready({ ...records, seasons: [] }) },
};
export const Empty: Story = {
  name: '빈 상태',
  args: { records: ready({ activeMeasures: [], openReports: [], seasons: [] }) },
};
export const SeasonLoading: Story = {
  name: '시즌 불러오는 중',
  args: { records: withCurrent({ records: { status: 'loading' } }) },
  play: openCurrent,
};
export const SeasonUnavailable: Story = {
  name: '시즌 못 불러옴',
  args: { records: withCurrent({ records: { status: 'unavailable' } }) },
  play: openCurrent,
};
const many = (more: MoreRead) =>
  withCurrent({
    reportCount: 24,
    measureCount: 0,
    records: { status: 'ready', value: { rows: manyFirst, hasMore: true, more } },
  });
export const SeasonMany: Story = {
  name: '시즌 기록 많음',
  args: { records: many('idle') },
  play: openCurrent,
};
export const SeasonLoadingMore: Story = {
  name: '시즌 더 불러오는 중',
  args: { records: many('pending') },
  play: openCurrent,
};
export const SeasonMoreFailed: Story = {
  name: '시즌 더 불러오지 못함',
  args: { records: many('failed') },
  play: openCurrent,
};
export const Loading: Story = { name: '불러오는 중', args: { records: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { records: { status: 'unavailable' } },
};

// Opening a folded season reads its list (a wait, then the rows); its line stays open.
function OpenSeasonDemo(args: Parameters<typeof RecordsScreen>[0]) {
  const [past, setPast] = useState<SeasonRecords>(pastSeason);
  return (
    <RecordsScreen
      {...args}
      records={ready({ ...records, seasons: [currentSeason, past, noSeason] })}
      onOpenSeason={() => {
        setPast((current) => ({ ...current, records: { status: 'loading' } }));
        setTimeout(
          () =>
            setPast((current) => ({
              ...current,
              records: {
                status: 'ready',
                value: { rows: pastEnded, hasMore: false, more: 'idle' },
              },
            })),
          900,
        );
      }}
    />
  );
}

export const OpenSeasonFlow: Story = {
  name: '흐름 · 지난 시즌 열기',
  render: (args) => <OpenSeasonDemo {...args} />,
};

// A season of many: its first twenty, then the rest under '더 보기'.
function MoreSeasonDemo(args: Parameters<typeof RecordsScreen>[0]) {
  const [rows, setRows] = useState(manyFirst);
  const [more, setMore] = useState<MoreRead>('idle');
  return (
    <RecordsScreen
      {...args}
      records={withCurrent({
        reportCount: 24,
        measureCount: 0,
        records: {
          status: 'ready',
          value: { rows, hasMore: rows.length < manyFirst.length + manyNext.length, more },
        },
      })}
      onMoreSeason={() => {
        setMore('pending');
        setTimeout(() => {
          setRows((current) => [...current, ...manyNext]);
          setMore('idle');
        }, 900);
      }}
    />
  );
}

export const MoreSeasonFlow: Story = {
  name: '흐름 · 시즌 더 보기',
  render: (args) => <MoreSeasonDemo {...args} />,
  play: openCurrent,
};

export const PastOpened: Story = {
  name: '지난 시즌 펼침',
  render: (args) => <OpenSeasonDemo {...args} />,
  play: async () => {
    await openSeason(/2026학년도 2학기 시즌/)();
    await expect(
      await screen.findByRole('link', { name: /탈퇴한 사용자 프로필/ }, { timeout: 3000 }),
    ).toBeVisible();
  },
};
