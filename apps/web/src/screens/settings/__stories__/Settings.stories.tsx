import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useCallback, useState } from 'react';
import { fn } from 'storybook/test';
import { usePageRead } from '@/hooks/usePageRead';
import { secondaryButton } from '@/screens/ui/controls';
import '@/styles/authFont';
import { SettingsScreen } from '../components/SettingsScreen';
import type { SettingsAccount } from '../model/settingsRows';

// The settings hub (/settings) the bar's gear opens (Owner 2026-12-28): the list of the settings' pages, and from lg the
// first page of the settings' menu.
const account: SettingsAccount = {
  email: 'student@kangwon.ac.kr',
  recoveryEmail: { kind: 'registered', address: 'roommate@gmail.com' },
  devices: { count: 3, current: 'Chrome · macOS' },
};

const meta = {
  title: 'Settings/Page/Hub',
  component: SettingsScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '설정 hub(`/settings`). 상단 막대의 톱니가 엽니다. 1024보다 좁으면 계정(로그인 이메일·비밀번호 변경·복구 이메일·로그인한 기기), 약관과 정보, 로그아웃과 탈퇴하기의 목록이고, 1024 이상이면 왼쪽 메뉴가 그 목록을 맡고 화면에는 계정 값과 로그아웃만 있습니다. 내 프로필·차단 관리·내 정보 열람·정정 요청은 막대 사람 아이콘의 내 정보에 있습니다.',
      },
    },
  },
  args: {
    account: { status: 'ready', value: account },
    unreadCount: 3,
    logout: 'idle',
    onLogout: fn(),
    onRetry: fn(),
    palette: 'dark',
  },
  argTypes: {
    logout: { control: 'radio', options: ['idle', 'pending', 'failed'] },
    palette: { control: 'radio', options: ['auto', 'dark', 'light'] },
  },
} satisfies Meta<typeof SettingsScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { name: '기본' };
export const DefaultLight: Story = { name: '기본 · light', args: { palette: 'light' } };
export const NoRecoveryEmail: Story = {
  name: '복구 이메일 없음',
  args: {
    account: { status: 'ready', value: { ...account, recoveryEmail: { kind: 'none' } } },
  },
};
export const RecoveryEmailUnread: Story = {
  name: '복구 이메일과 기기를 읽지 못함',
  args: { account: { status: 'ready', value: { email: account.email } } },
};
export const Loading: Story = { name: '불러오는 중', args: { account: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { account: { status: 'unavailable' } },
};
export const LoggingOut: Story = { name: '로그아웃 중', args: { logout: 'pending' } };
export const LogoutFailed: Story = { name: '로그아웃 실패', args: { logout: 'failed' } };

const speeds = [
  { name: '0.1초', ms: 100 },
  { name: '1.5초', ms: 1_500 },
] as const;

function SpeedRead({ ms, ...args }: Parameters<typeof SettingsScreen>[0] & { ms: number }) {
  const read = useCallback(
    async () =>
      new Promise<{ ok: true; data: SettingsAccount }>((resolve) => {
        setTimeout(() => resolve({ ok: true, data: account }), ms);
      }),
    [ms],
  );
  return <SettingsScreen {...args} account={usePageRead(read, { keep: 'never' }).state} />;
}

// The page's own read hook, answered so quickly that no bar shows and slowly enough that they do.
function SpeedDemo(args: Parameters<typeof SettingsScreen>[0]) {
  const [ms, setMs] = useState<number>(speeds[1].ms);
  const [opened, setOpened] = useState(0);
  return (
    <>
      <div className="flex flex-wrap gap-2 bg-layer-basement p-3 text-fg-neutral">
        {speeds.map((speed) => (
          <button
            key={speed.name}
            type="button"
            className={secondaryButton}
            onClick={() => {
              setMs(speed.ms);
              setOpened((count) => count + 1);
            }}
          >
            {speed.name} · 새로 열기
          </button>
        ))}
      </div>
      <SpeedRead key={opened} {...args} ms={ms} />
    </>
  );
}

export const Speeds: Story = {
  name: '흐름 · 0.1초와 1.5초',
  render: (args) => <SpeedDemo {...args} />,
};
