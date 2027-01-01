import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, screen, userEvent } from 'storybook/test';
import '@/styles/authFont';
import { ArrivalScreen } from '@/screens/account';
import { InquiriesScreen } from '@/screens/support';
import type { AuthPalette } from '@/screens/ui/form';
import { StandingNotice } from '@/screens/ui/frame';
import { NoticeBand } from '../components/NoticeBand';
import { NoticeWindow } from '../components/NoticeWindow';
import { bandNotices, type NoticeRow, type WindowNotice } from '../model/noticeRows';
import {
  critical,
  critical2,
  critical2Detail,
  criticalDetail,
  info,
  longDetail,
  longestTitle,
  maintenance,
  revisions,
  warning,
} from './fixtures';

// How a notice shows outside the list, on the arrival screen and on a service page: the band under the bar, the window of
// the critical ones, and pressing through them.
type Args = { palette: AuthPalette };

const meta = {
  title: 'Notices/Page/OnPages',
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '공지가 목록 밖에서 뜨는 모습: 중요는 도착 화면에서 창 한 번 뒤 띠, 점검·확인 필요는 막대 아래 띠, 공지는 목록에만. 띠는 한 번에 하나(가장 급한 것)이고 막대와 같은 바탕의 한 줄(휴대폰은 두 줄)에 종류, 제목, 점검 시간, "외 n건", 닫기. 창은 머리 줄, 공지 본문 전체, 단추 줄이고 하나씩 "다음 공지", 둘째부터 "이전 공지", 마지막은 "닫기", "다시 보지 않기". 본문을 읽지 못한 공지는 요약과 "공지 보기".',
      },
    },
  },
  args: { palette: 'dark' },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<Args>;
export default meta;

type Story = StoryObj<Args>;

const showing: readonly NoticeRow[] = [maintenance, warning, critical, critical2, info];
const both: readonly WindowNotice[] = [criticalDetail, critical2Detail];

function useClosed(rows: readonly NoticeRow[]) {
  const [closed, setClosed] = useState<readonly string[]>([]);
  return {
    open: rows.filter(({ id }) => !closed.includes(id)),
    close: (id: string) => setClosed((current) => [...current, id]),
  };
}

function Arrival({
  palette,
  rows,
  window = [],
  revisionNotices,
}: Args & {
  rows: readonly NoticeRow[];
  window?: readonly WindowNotice[];
  revisionNotices?: readonly LegalRevisionNotice[];
}) {
  const { open, close } = useClosed(rows);
  const [windowRows, setWindowRows] = useState(window);
  const endWindow = () => setWindowRows([]);
  return (
    <ArrivalScreen
      palette={palette}
      revisionNotices={revisionNotices}
      topNotice={(inner) => (
        <NoticeBand notices={bandNotices(open)} inner={inner} onClose={close} />
      )}
      overlay={
        windowRows.length > 0 ? (
          <NoticeWindow
            notices={windowRows}
            onClose={endWindow}
            onOpen={fn()}
            onHide={close}
            onDismiss={endWindow}
          />
        ) : null
      }
    />
  );
}

export const ArrivalWarning: Story = {
  name: '도착 화면 · 확인 필요 띠',
  render: (args) => <Arrival {...args} rows={[warning, info]} />,
};
export const ArrivalMaintenance: Story = {
  name: '도착 화면 · 점검 띠와 더 보기',
  render: (args) => <Arrival {...args} rows={[warning, maintenance, info]} />,
};
export const ArrivalWindow: Story = {
  name: '흐름 · 중요 공지 창 넘기기',
  render: (args) => <Arrival {...args} rows={showing} window={both} />,
};
export const ArrivalWindowSecond: Story = {
  name: '도착 화면 · 중요 공지 창 둘째',
  render: (args) => <Arrival {...args} rows={showing} window={both} />,
  play: async () => {
    await userEvent.click(await screen.findByRole('button', { name: '다음 공지' }));
    await expect(await screen.findByRole('button', { name: '이전 공지' })).toBeVisible();
  },
};
export const ArrivalWindowSingle: Story = {
  name: '도착 화면 · 중요 공지 창 하나',
  render: (args) => <Arrival {...args} rows={[critical]} window={[criticalDetail]} />,
};
export const ArrivalWindowLong: Story = {
  name: '도착 화면 · 중요 공지 창 긴 글',
  render: (args) => <Arrival {...args} rows={showing} window={[longDetail, criticalDetail]} />,
};
export const ArrivalWindowUnread: Story = {
  name: '도착 화면 · 중요 공지 창 본문을 읽지 못함',
  render: (args) => <Arrival {...args} rows={[critical]} window={[{ ...critical, body: null }]} />,
};
export const ArrivalCritical: Story = {
  name: '도착 화면 · 중요 띠',
  render: (args) => <Arrival {...args} rows={showing} />,
};
// The two bands of one screen: the legal revision over the bar, the notice under it.
export const ArrivalWithRevision: Story = {
  name: '도착 화면 · 개정 예고와 공지 띠',
  render: (args) => <Arrival {...args} rows={[maintenance, warning]} revisionNotices={revisions} />,
};
export const ArrivalLongestTitle: Story = {
  name: '도착 화면 · 가장 긴 제목의 띠',
  render: (args) => <Arrival {...args} rows={[{ ...maintenance, title: longestTitle }, warning]} />,
};
export const ArrivalNone: Story = {
  name: '도착 화면 · 띠 없음(공지만)',
  render: (args) => <Arrival {...args} rows={[info]} />,
};

function OnServicePage({ palette }: Args) {
  const { open, close } = useClosed([maintenance, warning]);
  return (
    <StandingNotice
      value={(inner) => <NoticeBand notices={bandNotices(open)} inner={inner} onClose={close} />}
    >
      <InquiriesScreen
        palette={palette}
        unreadCount={0}
        inquiries={{
          status: 'ready',
          value: { active: { rows: [], hasMore: false }, closed: { rows: [], hasMore: false } },
        }}
      />
    </StandingNotice>
  );
}

export const ServicePageBand: Story = {
  name: '운영 화면 · 점검 띠',
  render: (args) => <OnServicePage {...args} />,
};

export const BandFlow: Story = {
  name: '흐름 · 띠 닫기',
  render: (args) => <Arrival {...args} rows={[warning, maintenance, critical]} />,
};
