import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { Route } from 'next';
import { Fragment } from 'react';
import '@/styles/authFont';
import { BearFace } from '../bear';
import { ConnectionNotice } from '../connection';
import { bearNames } from '../model/bears';
import { InsideBar, MemberShell, type ShellPaths } from '../shell';

// The pages of the tabs have no address yet.
const paths: ShellPaths = {
  home: '/#home' as Route,
  find: '/#find' as Route,
  talks: '/#talks' as Route,
  matches: '/#matches' as Route,
  profile: '/#profile' as Route,
};

/** Something of color to pass under the glass of the tabs. */
function Faces() {
  return (
    <div className="flex justify-between">
      {bearNames.slice(1, 5).map((bear) => (
        <BearFace key={bear} bear={bear} className="size-16" />
      ))}
    </div>
  );
}

/** Lines enough for the page to scroll under the bar and the tabs. */
function Lines({ count, titled = true }: { count: number; titled?: boolean }) {
  return (
    <div className="flex flex-col gap-6 text-body">
      {titled ? <h1 className="text-title-2 font-extrabold">화면 제목</h1> : null}
      {Array.from({ length: count }, (_, line) => (
        <Fragment key={line}>
          <p>{line + 1}번째 줄입니다. 막대와 탭 아래로 지나가는 모습을 봅니다.</p>
          {line % 4 === 3 ? <Faces /> : null}
        </Fragment>
      ))}
    </div>
  );
}

const meta = {
  title: 'UI/MemberShell',
  component: MemberShell,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '로그인한 뒤의 탭 화면이 함께 쓰는 틀입니다(Owner 2027-01-01, 2027-01-02). 휴대전화와 태블릿에서는 떠 있는 탭이 화면 아래에, 1024px부터는 막대 가운데에 섭니다. 탭에서 연 안쪽 화면(`inside`)에는 휴대전화의 떠 있는 탭이 없습니다. 막대에는 로고, 고객센터, 알림만 있습니다.',
      },
    },
  },
  args: {
    homeHref: '/account',
    current: 'home',
    paths,
    bear: 'headphones',
    unreadCount: 2,
    palette: 'light',
    children: <Lines count={3} />,
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof MemberShell>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Home: Story = { name: '홈 탭' };
export const Profile: Story = { name: '프로필 탭', args: { current: 'profile' } };
export const ProfileDark: Story = {
  name: '프로필 탭 · dark',
  args: { current: 'profile', palette: 'dark' },
};
export const Waiting: Story = {
  name: '안 읽은 알림, 대화, 답할 요청이 열을 넘음',
  args: { current: 'find', unreadCount: 12, waitingTalks: 12, waitingMatches: 12 },
};
export const Long: Story = {
  name: '긴 화면',
  args: { current: 'find', waitingTalks: 5, waitingMatches: 2, children: <Lines count={40} /> },
};
export const LongDark: Story = {
  name: '긴 화면 · dark',
  args: { ...Long.args, palette: 'dark' },
};
export const Inside: Story = {
  name: '탭에서 연 안쪽 화면',
  args: { current: 'profile', unreadCount: 0, inside: true },
};
export const InsideWithBar: Story = {
  name: '안쪽 화면의 막대',
  args: {
    ...Inside.args,
    bar: <InsideBar back={'/#profile' as Route} title="차단하거나 숨긴 사람" />,
    children: <p>휴대전화에서는 뒤로 가는 길과 제목이 막대 자리에 섭니다.</p>,
  },
};
export const InsideWithEnd: Story = {
  name: '안쪽 화면의 막대 · 끝의 할 일',
  args: {
    ...InsideWithBar.args,
    children: <Lines count={40} titled={false} />,
    bar: (
      <InsideBar
        back={'/#profile' as Route}
        title="차단하거나 숨긴 사람"
        end={
          <button
            type="button"
            className="inline-flex min-h-target-primary items-center rounded-action bg-brand-solid px-4 text-body-sm font-bold text-fg-on-brand focus-visible:focus-ring"
          >
            저장
          </button>
        }
      />
    ),
  },
};
export const InsideWithFace: Story = {
  name: '안쪽 화면의 막대 · 얼굴과 단추',
  args: {
    ...Inside.args,
    current: 'talks',
    palette: 'dark',
    bar: (
      <InsideBar
        start
        back={'/#talks' as Route}
        title={
          <span className="flex items-center gap-2.5">
            <BearFace bear="glasses" className="size-9" />
            이른아침
          </span>
        }
        end={
          <button
            type="button"
            className="inline-flex min-h-target-primary items-center rounded-action bg-brand-solid px-4 text-body-sm font-bold text-fg-on-brand focus-visible:focus-ring"
          >
            할 일
          </button>
        }
      />
    ),
    children: <p>얼굴과 이름은 뒤로 가는 길 옆에 섭니다.</p>,
  },
};
// The notice stands outside the page, as the app's root layout has it.
export const Connection: Story = {
  name: '연결 안내가 뜬 화면',
  args: { ...Long.args },
  decorators: [
    (Story) => (
      <>
        <Story />
        <ConnectionNotice shown phase="offered" onRetry={() => undefined} palette="light" />
      </>
    ),
  ],
};
