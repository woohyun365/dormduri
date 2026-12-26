import type { AuthSessionDevice } from '@repo/account-contract';
import { AUTH_UNKNOWN_DEVICE_NAME } from '@repo/account-contract';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import '@/styles/authFont';
import { DevicesScreen } from '../components/DevicesScreen';

const devices: AuthSessionDevice[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    clientKind: 'WEB',
    deviceName: 'Chrome · macOS',
    createdAt: '2026-12-01T09:00:00+09:00',
    lastUsedAt: '2026-12-09T15:02:00+09:00',
    current: true,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    clientKind: 'WEB',
    deviceName: 'Safari · iOS',
    createdAt: '2026-12-02T09:00:00+09:00',
    lastUsedAt: '2026-12-08T23:40:00+09:00',
    current: false,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    clientKind: 'MOBILE',
    deviceName: AUTH_UNKNOWN_DEVICE_NAME,
    createdAt: '2025-11-20T09:00:00+09:00',
    lastUsedAt: '2025-12-02T09:15:00+09:00',
    current: false,
  },
];
const ready = { status: 'ready', devices } as const;
const safari = devices[1]!.id;

// The devices signed in (frame K). Dark is the default palette (Owner 2026-12-09); the product page follows the
// OS color setting (auto).
const meta = {
  title: 'Account/Page/Devices',
  component: DevicesScreen,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "로그인한 기기(`/account/devices`, 골격 K). 이 기기를 먼저, 다른 기기는 마지막 사용 순으로 두고 종류와 한국 시간 마지막 사용을 적습니다. 다른 기기는 그 행에서 묻고(취소·빨간 로그아웃) 로그아웃합니다. 이 기기는 로그아웃으로 끝내므로 단추가 없습니다. 다른 기기가 있으면 목록 아래 '다른 기기 모두 로그아웃'이 있고, 같은 꼴로 몇 대인지 물은 뒤 한 번에 끝내고 끝낸 수를 알립니다.",
      },
    },
  },
  args: {
    list: ready,
    now: new Date('2026-12-10T12:00:00+09:00'),
    confirming: null,
    ending: null,
    othersQuestion: 'closed',
    notice: null,
    focus: null,
    onAsk: fn(),
    onCancel: fn(),
    onConfirm: fn(),
    onRetry: fn(),
    onAskOthers: fn(),
    onConfirmOthers: fn(),
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof DevicesScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Confirm: Story = { name: '로그아웃 확인', args: { confirming: safari } };
export const Ending: Story = {
  name: '로그아웃 중',
  args: { confirming: safari, ending: safari },
};
export const Ended: Story = {
  name: '로그아웃함',
  args: {
    list: { status: 'ready', devices: devices.filter(({ id }) => id !== safari) },
    notice: { kind: 'ended', device: 'Safari · iOS' },
  },
};
export const Failed: Story = { name: '로그아웃 실패', args: { notice: { kind: 'failed' } } };
export const OnlyThis: Story = {
  name: '이 기기만',
  args: { list: { status: 'ready', devices: devices.slice(0, 1) } },
};
export const OthersConfirm: Story = {
  name: '모두 로그아웃 확인',
  args: { othersQuestion: 'asking' },
};
export const OthersEnding: Story = {
  name: '모두 로그아웃 중',
  args: { othersQuestion: 'ending' },
};
export const OthersEnded: Story = {
  name: '모두 로그아웃함',
  args: {
    list: { status: 'ready', devices: devices.slice(0, 1) },
    notice: { kind: 'ended-others', count: 2 },
  },
};
export const OthersNoneLeft: Story = {
  name: '모두 로그아웃함 · 남은 기기 없었음',
  args: {
    list: { status: 'ready', devices: devices.slice(0, 1) },
    notice: { kind: 'ended-others', count: 0 },
  },
};
export const OthersConfirmLight: Story = {
  name: '모두 로그아웃 확인 · light',
  args: { othersQuestion: 'asking', palette: 'light' },
};
export const Loading: Story = { name: '불러오는 중', args: { list: { status: 'loading' } } };
export const Slow: Story = { name: '느린 연결', args: { list: { status: 'slow' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { list: { status: 'unavailable' } },
};
export const ConfirmLight: Story = {
  name: '로그아웃 확인 · light',
  args: { confirming: safari, palette: 'light' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
