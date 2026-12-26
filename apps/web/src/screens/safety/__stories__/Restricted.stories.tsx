import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import '@/styles/authFont';
import { RestrictedScreen } from '../components/RestrictedScreen';
import type { Restriction } from '../model/restriction';
import {
  restrictedBanned,
  restrictedOpenEnded,
  restrictedOthers,
  restrictedSuspended,
} from './fixtures';

// The page a suspended or banned member lands on, its one appeal in each state, and the read states.
const meta = {
  title: 'Safety/Page/Restricted',
  component: RestrictedScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '정지 안내(`/restricted`). 정지된 회원이 로그인하면 여기로 옴. 위에 정지 중·영구 정지와 끝나는 시각, 조치 내용(조치·이유·시작·정지 해제·근거), 이의 신청 줄(조치마다 한 번. 안 했으면 이의 신청하기, 했으면 보낸 이의 신청과 상태), 함께 진행 중인 조치, 지금 할 수 있는 일(내 문의·개인정보 요청·탈퇴 요청·공지·자주 묻는 질문). 제목과 끝나는 시각은 session이 알려 주므로 조치를 읽는 동안에도 보임. 위 단추는 로그아웃 하나.',
      },
    },
  },
  args: {
    summary: { kind: 'SUSPENSION', end: restrictedSuspended.end },
    restriction: { status: 'ready', value: restrictedSuspended },
    bar: { logout: 'idle', onLogout: fn() },
    onRetry: fn(),
    palette: 'light',
  },
  argTypes: {
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof RestrictedScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

const ready = (value: Restriction) =>
  ({
    summary: { kind: value.kind, end: value.end },
    restriction: { status: 'ready', value },
  }) satisfies Story['args'];
const appealed = (state: NonNullable<Restriction['appeal']>['state']) =>
  ready({
    ...restrictedSuspended,
    appeal: { inquiryId: 'q5', sentAt: '12월 18일', state },
  });

export const Suspended: Story = {
  name: '정지 · 끝나는 시각',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: /^이의 신청하기/ })).toBeVisible();
    await expect(canvas.getByRole('button', { name: '로그아웃' })).toBeEnabled();
  },
};
export const OpenEnded: Story = { name: '정지 · 끝 없음', args: ready(restrictedOpenEnded) };
export const Banned: Story = { name: '영구 정지', args: ready(restrictedBanned) };
export const AppealReviewing: Story = { name: '이의 검토 중', args: appealed('reviewing') };
export const AppealAsked: Story = { name: '이의 답변 필요', args: appealed('asked') };
export const AppealReviewed: Story = { name: '이의 검토 마침', args: appealed('reviewed') };
export const AppealUpheld: Story = {
  name: '이의 결과 · 유지',
  args: ready({
    ...restrictedSuspended,
    appeal: { inquiryId: 'q5', sentAt: '12월 18일', state: 'reviewed', decision: 'UPHELD' },
  }),
};
export const FromAppeal: Story = {
  name: '이의로 변경된 정지',
  args: ready({ ...restrictedSuspended, fromAppeal: true }),
};
export const WithOthers: Story = {
  name: '함께 진행 중인 조치',
  args: ready({ ...restrictedSuspended, others: restrictedOthers }),
};
export const Checking: Story = {
  name: 'session 확인 중',
  args: { summary: null, restriction: { status: 'loading' } },
};
export const Loading: Story = {
  name: '조치 불러오는 중',
  args: { restriction: { status: 'loading' } },
};
export const Slow: Story = { name: '느린 연결', args: { restriction: { status: 'slow' } } };
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { restriction: { status: 'unavailable' } },
};
export const Unknown: Story = {
  name: '조치를 찾지 못함',
  args: { restriction: { status: 'ready', value: null } },
};
export const LoggingOut: Story = {
  name: '로그아웃 중',
  args: { bar: { logout: 'pending', onLogout: fn() } },
};
export const LogoutFailed: Story = {
  name: '로그아웃 못 함',
  args: { bar: { logout: 'failed', onLogout: fn() } },
};
export const SuspendedDark: Story = { name: '정지 · dark', args: { palette: 'dark' } };
export const BannedDark: Story = {
  name: '영구 정지 · dark',
  args: { ...ready(restrictedBanned), palette: 'dark' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
