import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { Callout } from '../form';
import { RevisionNoticeBand } from '../frame/RevisionNoticeBand';
import { ListPane } from '../list/ListPane';
import type { RevisionLine } from '../model/revisionNotices';
import { ActivityPage } from '../nav/ActivityPage';

const lines: RevisionLine[] = [
  { kind: 'PRIVACY_POLICY', versionKey: '2027-01-15', appliesFrom: '2027-01-15' },
  { kind: 'TERMS_OF_SERVICE', versionKey: '2027-01-15', appliesFrom: '2027-01-15' },
];

// The band places are given the column's width classes; the band lines its words up with the column.
const band = (width: string) => `mx-auto box-content px-gutter lg:px-10 ${width}`;

function Body() {
  return (
    <div className="flex flex-col gap-3 text-body">
      <p>운영 화면 본문 자리입니다. 목록·상세·폼이 이 칸에 들어갑니다.</p>
      <p className="text-fg-muted">막대·메뉴·띠의 자리와 폭만 보는 fixture입니다.</p>
    </div>
  );
}

type FrameProps = {
  signedIn: boolean;
  revision?: boolean;
  notice?: boolean;
  pane?: boolean;
  palette?: 'auto' | 'dark' | 'light';
};

function Frame({ signedIn, revision, notice, pane, palette = 'dark' }: FrameProps): ReactNode {
  return (
    <ActivityPage
      current="notices"
      viewer={
        signedIn ? { signedIn: true, unreadCount: 3 } : { signedIn: false, returnTo: '/notices' }
      }
      palette={palette}
      homeHref="/"
      title={pane ? '1월 정기 점검 안내' : '공지'}
      description={pane ? undefined : '서비스 소식과 점검 일정을 알려 드려요.'}
      back={pane ? [{ href: '/notices', label: '공지사항' }] : true}
      aboveBar={
        revision ? (width) => <RevisionNoticeBand lines={lines} inner={band(width)} /> : undefined
      }
      topNotice={
        notice
          ? (width) => (
              <div className={`${band(width)} pt-4`}>
                <Callout tone="info" title="1월 15일 02:00~04:00에 점검이 있어요." role="status" />
              </div>
            )
          : undefined
      }
      listPane={
        pane ? (
          <ListPane
            title="공지"
            href="/notices"
            list={{ status: 'ready', value: ['1월 정기 점검 안내', '설 연휴 고객센터 운영'] }}
          >
            {(rows) => (
              <ul className="flex flex-col gap-1 px-1 text-body-sm">
                {rows.map((row) => (
                  <li key={row}>{row}</li>
                ))}
              </ul>
            )}
          </ListPane>
        ) : undefined
      }
    >
      <Body />
    </ActivityPage>
  );
}

const meta = {
  title: 'UI/ServicePage',
  component: Frame,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '운영 화면의 골격 A(Owner OUX-Q10). 회원은 lg부터 왼쪽 활동 메뉴와 막대의 알림·고객센터 icon을 둡니다. 제목 위에는 윗 화면까지의 경로가, 윗 화면이 없으면 제목 앞에 뒤로 가기 화살표가 섭니다(Owner 2026-12-26). 로그인하지 않은 사람은 한 칸과 이 화면으로 돌아오는 로그인 link를 둡니다. 막대 위에는 도착 화면과 같은 개정 예고 띠, 막대 아래에는 서비스 공지 띠 자리가 있고 둘 다 본문 칸 폭을 따릅니다. 상세 화면은 2xl부터 속한 목록을 옆에 둡니다(Owner OUX-Q16).',
      },
    },
  },
  args: { signedIn: true, palette: 'dark' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof Frame>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Member: Story = { name: '회원 · 메뉴' };
export const MemberLight: Story = { name: '회원 · 메뉴 · light', args: { palette: 'light' } };
export const Guest: Story = { name: '비회원 · 한 칸', args: { signedIn: false } };
export const RevisionNotice: Story = { name: '막대 위 개정 예고', args: { revision: true } };
export const TopNotice: Story = { name: '막대 아래 공지 띠', args: { notice: true } };
export const BothBands: Story = {
  name: '띠 둘',
  args: { revision: true, notice: true, signedIn: false },
};
export const WithListPane: Story = { name: '상세 · 옆 목록(2xl)', args: { pane: true } };
