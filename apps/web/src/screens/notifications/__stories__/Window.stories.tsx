import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import type { AuthPalette } from '@/screens/ui/form';
import { ActivityPage } from '@/screens/ui/nav';
import { NotificationWindowContext } from '@/screens/ui/nav/notificationWindow';
import { NotificationWindowScreen } from '../components/NotificationWindowScreen';
import type { InboxList } from '../components/NotificationsScreen';
import { longTitleRow, rows } from './rows';

const list = (value = rows): InboxList => ({
  read: { status: 'ready', value: { rows: value, hasMore: true } },
  more: 'idle',
});

type WindowProps = Parameters<typeof NotificationWindowScreen>[0];

function BellPage({ palette, ...window }: Omit<WindowProps, 'onClose'> & { palette: AuthPalette }) {
  const load = () =>
    Promise.resolve(({ onClose }: { onClose: () => void }) => (
      <NotificationWindowScreen {...window} onClose={onClose} />
    ));
  return (
    <NotificationWindowContext value={load}>
      <ActivityPage
        current="blocks"
        viewer={{ signedIn: true, unreadCount: window.unreadCount ?? 0 }}
        homeHref="/"
        palette={palette}
        title="차단 관리"
      >
        <p className="text-body text-fg-muted">종을 누르면 창이 열립니다.</p>
      </ActivityPage>
    </NotificationWindowContext>
  );
}

const meta = {
  title: 'Notifications/Window/Bell',
  component: BellPage,
  tags: ['knu-layer', 'autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '종 아래 창(1024px부터). 최근 알림 다섯 줄, 모두 읽음, 전체 보기. 여는 것만으로는 읽음이 되지 않고, 줄을 누르면 그 화면을 열고 창을 닫음. 더 좁은 화면의 종은 알림함으로 바로 감.',
      },
    },
  },
  args: { list: list(), unreadCount: 3, palette: 'dark' },
  argTypes: { palette: { control: 'radio', options: ['auto', 'dark', 'light'] } },
} satisfies Meta<typeof BellPage>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Newest: Story = { name: '최근 알림' };
export const ManyUnread: Story = { name: '안 읽은 알림 10개 이상 · 9+', args: { unreadCount: 28 } };
export const LongTitle: Story = { name: '긴 제목', args: { list: list([longTitleRow, ...rows]) } };
export const Empty: Story = { name: '빈 상태', args: { list: list([]), unreadCount: 0 } };
export const Loading: Story = {
  name: '불러오는 중',
  args: { list: { read: { status: 'loading' } } },
};
export const Unavailable: Story = {
  name: '못 불러옴',
  args: { list: { read: { status: 'unavailable' } } },
};
export const MarkFailed: Story = { name: '모두 읽음 실패', args: { markAll: 'failed' } };
