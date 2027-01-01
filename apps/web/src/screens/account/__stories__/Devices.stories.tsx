import type { AuthSessionDevice } from '@repo/account-contract';
import { AUTH_UNKNOWN_DEVICE_NAME } from '@repo/account-contract';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState, type ComponentProps } from 'react';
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
    id: '00000000-0000-4000-8000-000000000004',
    clientKind: 'WEB',
    deviceName: 'Safari · iPadOS',
    createdAt: '2026-12-02T09:00:00+09:00',
    lastUsedAt: '2026-12-07T20:10:00+09:00',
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

// The screen with its window opening and closing by its own buttons, as on the page.
function Asking(args: ComponentProps<typeof DevicesScreen>) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [others, setOthers] = useState(false);
  return (
    <DevicesScreen
      {...args}
      confirming={confirming}
      othersQuestion={others ? 'asking' : 'closed'}
      onAsk={setConfirming}
      onAskOthers={() => setOthers(true)}
      onCancel={() => {
        setConfirming(null);
        setOthers(false);
      }}
    />
  );
}

// The devices signed in. Dark is the default palette (Owner 2026-12-09); the product page follows the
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
          "로그인한 기기(`/account/devices`). 이 기기를 먼저, 다른 기기는 마지막 사용 순으로 두고 종류와 한국 시간 마지막 사용을 적습니다. 그림은 이름의 운영체제를 따라 휴대전화·태블릿·컴퓨터로 나뉩니다. 다른 기기는 그 행의 단추를 누르면 화면 가운데 창에서 묻고(취소·빨간 로그아웃) 로그아웃합니다. 이 기기는 로그아웃으로 끝내므로 단추가 없습니다. 다른 기기가 있으면 목록 아래 '다른 기기 모두 로그아웃'이 있고, 같은 창으로 몇 대인지 물은 뒤 한 번에 끝냅니다. 끝났다는 말은 화면 위 알약(UI/Feedback)이 하고, 끝낼 기기가 없었다는 말만 목록 위에 남습니다. 실패하면 이유가 누른 줄 아래에, 모두 로그아웃은 그 단추 바로 위에 섭니다.",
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
    unreadCount: 3,
    palette: 'dark',
  },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof DevicesScreen>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Dark: Story = { name: 'dark' };
export const Light: Story = { name: 'light', args: { palette: 'light' } };
export const Pressed: Story = {
  name: '눌러서 묻기',
  render: (args) => <Asking {...args} />,
};
export const Confirm: Story = { name: '로그아웃 확인', args: { confirming: safari } };
export const Ending: Story = {
  name: '로그아웃 중',
  args: { confirming: safari, ending: safari },
};
export const Gone: Story = {
  name: '이미 로그아웃된 기기',
  args: {
    list: { status: 'ready', devices: devices.filter(({ id }) => id !== safari) },
    notice: { kind: 'gone' },
  },
};
export const Failed: Story = {
  name: '로그아웃 실패',
  args: { notice: { kind: 'failed', id: '00000000-0000-4000-8000-000000000002' } },
};
export const OthersFailed: Story = {
  name: '모두 로그아웃 실패',
  args: { notice: { kind: 'network' } },
};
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
export const OthersNoneLeft: Story = {
  name: '모두 로그아웃 · 남은 기기 없었음',
  args: {
    list: { status: 'ready', devices: devices.slice(0, 1) },
    notice: { kind: 'none' },
  },
};
export const OthersConfirmLight: Story = {
  name: '모두 로그아웃 확인 · light',
  args: { othersQuestion: 'asking', palette: 'light' },
};
export const Loading: Story = { name: '불러오는 중', args: { list: { status: 'loading' } } };
export const Unavailable: Story = {
  name: '불러오지 못함',
  args: { list: { status: 'unavailable' } },
};
export const ConfirmLight: Story = {
  name: '로그아웃 확인 · light',
  args: { confirming: safari, palette: 'light' },
};
export const Auto: Story = { name: 'OS 설정 따름(auto)', args: { palette: 'auto' } };
