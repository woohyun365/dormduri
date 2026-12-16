import type { AuthSessionDevice } from '@repo/account-contract';
import { AUTH_UNKNOWN_DEVICE_NAME } from '@repo/account-contract';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { accountMenuCopy } from '../model/accountCopy';
import { devicesCopy } from '../model/devicesCopy';
import { DevicesScreen, type DevicesScreenProps } from './DevicesScreen';

const devices: AuthSessionDevice[] = [
  {
    id: 'safari',
    clientKind: 'WEB',
    deviceName: 'Safari · iOS',
    createdAt: '2026-12-02T00:00:00Z',
    lastUsedAt: '2026-12-08T14:40:00Z',
    current: false,
  },
  {
    id: 'this',
    clientKind: 'WEB',
    deviceName: 'Chrome · macOS',
    createdAt: '2026-12-01T00:00:00Z',
    lastUsedAt: '2026-12-09T06:02:00Z',
    current: true,
  },
  {
    id: 'unknown',
    clientKind: 'MOBILE',
    deviceName: AUTH_UNKNOWN_DEVICE_NAME,
    createdAt: '2026-11-20T00:00:00Z',
    lastUsedAt: '2026-12-02T00:15:00Z',
    current: false,
  },
];

function renderScreen(props: Partial<DevicesScreenProps> = {}) {
  const handlers = {
    onAsk: vi.fn(),
    onCancel: vi.fn(),
    onConfirm: vi.fn(),
    onRetry: vi.fn(),
    onAskOthers: vi.fn(),
    onConfirmOthers: vi.fn(),
  };
  const view = render(
    <DevicesScreen
      list={{ status: 'ready', devices }}
      now={new Date('2026-12-10T03:00:00Z')}
      confirming={null}
      ending={null}
      othersQuestion="closed"
      notice={null}
      focus={null}
      {...handlers}
      {...props}
    />,
  );
  return { ...view, ...handlers };
}

// The same screen with other props, for a rerender.
function screenWith(props: Partial<DevicesScreenProps>) {
  return (
    <DevicesScreen
      list={{ status: 'ready', devices }}
      now={new Date('2026-12-10T03:00:00Z')}
      confirming={null}
      ending={null}
      othersQuestion="closed"
      notice={null}
      focus={null}
      onAsk={vi.fn()}
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
      onRetry={vi.fn()}
      onAskOthers={vi.fn()}
      onConfirmOthers={vi.fn()}
      {...props}
    />
  );
}

const rows = () =>
  within(screen.getByRole('list', { name: devicesCopy.listName })).getAllByRole('listitem');

// The devices signed in.
describe('DevicesScreen', () => {
  it('shows this device first with its mark and no button, the others by latest use with their kind and last use', () => {
    renderScreen();

    expect(screen.getByRole('link', { name: accountMenuCopy.devices })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const [first, second, third] = rows();
    expect(first).toHaveTextContent('Chrome · macOS');
    expect(first).toHaveTextContent(devicesCopy.current);
    expect(within(first!).queryByRole('button')).toBeNull();
    expect(second).toHaveTextContent('Safari · iOS');
    expect(second).toHaveTextContent(`웹 · ${devicesCopy.lastUsed('12월 8일 오후 11:40')}`);
    expect(third).toHaveTextContent(`앱 · ${devicesCopy.lastUsed('12월 2일 오전 9:15')}`);
    expect(
      within(third!).getByRole('button', {
        name: `${devicesCopy.logout} (${AUTH_UNKNOWN_DEVICE_NAME})`,
      }),
    ).toBeInTheDocument();
  });

  it('asks in the row before ending another device, with the focus on its cancel button', () => {
    const { onAsk, onConfirm, onCancel, rerender } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` }));
    expect(onAsk).toHaveBeenCalledWith('safari');

    rerender(
      <DevicesScreen
        list={{ status: 'ready', devices }}
        now={new Date('2026-12-10T03:00:00Z')}
        confirming="safari"
        ending={null}
        othersQuestion="closed"
        notice={null}
        focus={null}
        onAsk={onAsk}
        onCancel={onCancel}
        onConfirm={onConfirm}
        onRetry={vi.fn()}
        onAskOthers={vi.fn()}
        onConfirmOthers={vi.fn()}
      />,
    );
    const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
    expect(question).toHaveTextContent(devicesCopy.confirmBody('Safari · iOS'));
    expect(within(question).getByRole('button', { name: devicesCopy.cancel })).toHaveFocus();
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.logout }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.cancel }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('takes no second press while the logout runs', () => {
    const { onConfirm } = renderScreen({ confirming: 'safari', ending: 'safari' });
    const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
    const logout = within(question).getByRole('button', { name: devicesCopy.logout });

    expect(logout).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(logout);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(devicesCopy.loggingOut('Safari · iOS'))).toHaveAttribute(
      'role',
      'status',
    );
  });

  it('says which device logged out, or that it was gone already, or that it failed', () => {
    renderScreen({ notice: { kind: 'ended', device: 'Safari · iOS' } });
    expect(screen.getByText(devicesCopy.loggedOut('Safari · iOS'))).toBeInTheDocument();
    cleanup();

    renderScreen({ notice: { kind: 'gone' } });
    expect(screen.getByText(devicesCopy.gone)).toBeInTheDocument();
    cleanup();

    renderScreen({ notice: { kind: 'failed' } });
    expect(screen.getByRole('alert')).toHaveTextContent(devicesCopy.logoutFailed.title);
  });

  it('stops at a way to read the list again when it could not load', () => {
    const { onRetry } = renderScreen({ list: { status: 'unavailable' } });

    expect(screen.queryByRole('list', { name: devicesCopy.listName })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: devicesCopy.loadFailed.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('offers to end every other device under the list only while another device is listed', () => {
    const { onAskOthers } = renderScreen();
    const all = screen.getByRole('button', { name: devicesCopy.logoutOthers });
    expect(screen.getByRole('list', { name: devicesCopy.listName })).not.toContainElement(all);
    fireEvent.click(all);
    expect(onAskOthers).toHaveBeenCalledTimes(1);
    cleanup();

    renderScreen({ list: { status: 'ready', devices: devices.filter((d) => d.current) } });
    expect(screen.queryByRole('button', { name: devicesCopy.logoutOthers })).toBeNull();
  });

  it('asks before ending every other device, naming how many, with the focus on its cancel button', () => {
    const { onConfirmOthers, onCancel, rerender } = renderScreen();
    rerender(
      <DevicesScreen
        list={{ status: 'ready', devices }}
        now={new Date('2026-12-10T03:00:00Z')}
        confirming={null}
        ending={null}
        othersQuestion="asking"
        notice={null}
        focus={null}
        onAsk={vi.fn()}
        onCancel={onCancel}
        onConfirm={vi.fn()}
        onRetry={vi.fn()}
        onAskOthers={vi.fn()}
        onConfirmOthers={onConfirmOthers}
      />,
    );

    expect(screen.queryByRole('button', { name: devicesCopy.logoutOthers })).toBeNull();
    const question = screen.getByRole('group', { name: devicesCopy.othersConfirmTitle });
    expect(question).toHaveTextContent(devicesCopy.othersConfirmBody(2));
    expect(within(question).getByRole('button', { name: devicesCopy.cancel })).toHaveFocus();
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.othersConfirm }));
    expect(onConfirmOthers).toHaveBeenCalledTimes(1);
    fireEvent.click(within(question).getByRole('button', { name: devicesCopy.cancel }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('brings the focus back to the button when the question about every other device closes', () => {
    const { rerender } = renderScreen({ othersQuestion: 'asking' });
    rerender(
      <DevicesScreen
        list={{ status: 'ready', devices }}
        now={new Date('2026-12-10T03:00:00Z')}
        confirming={null}
        ending={null}
        othersQuestion="closed"
        notice={null}
        focus={null}
        onAsk={vi.fn()}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
        onRetry={vi.fn()}
        onAskOthers={vi.fn()}
        onConfirmOthers={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: devicesCopy.logoutOthers })).toHaveFocus();
  });

  it('takes no second press while every other device logs out', () => {
    const { onConfirmOthers, onCancel } = renderScreen({ othersQuestion: 'ending' });
    const question = screen.getByRole('group', { name: devicesCopy.othersConfirmTitle });
    const confirm = within(question).getByRole('button', { name: devicesCopy.othersConfirm });
    const cancel = within(question).getByRole('button', { name: devicesCopy.cancel });

    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(confirm);
    fireEvent.click(cancel);
    expect(onConfirmOthers).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByText(devicesCopy.loggingOutOthers)).toHaveAttribute('role', 'status');
  });

  it('says how many other devices logged out, or that none was left', () => {
    renderScreen({
      list: { status: 'ready', devices: devices.filter((d) => d.current) },
      notice: { kind: 'ended-others', count: 2 },
    });
    expect(screen.getByRole('status')).toHaveTextContent(devicesCopy.loggedOutOthers(2));
    cleanup();

    renderScreen({
      list: { status: 'ready', devices: devices.filter((d) => d.current) },
      notice: { kind: 'ended-others', count: 0 },
    });
    expect(screen.getByRole('status')).toHaveTextContent(devicesCopy.noOthers);
  });

  it('keeps the focus on the row question that opens as the question about every other device closes', () => {
    const { rerender } = renderScreen({ othersQuestion: 'asking' });

    rerender(screenWith({ confirming: 'safari', othersQuestion: 'closed' }));

    const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
    expect(within(question).getByRole('button', { name: devicesCopy.cancel })).toHaveFocus();
  });

  it('keeps the focus on the question of a row above that opens as the question of a row below closes', () => {
    const { rerender } = renderScreen({ confirming: 'unknown' });

    rerender(screenWith({ confirming: 'safari' }));

    const question = screen.getByRole('group', { name: devicesCopy.confirmTitle });
    expect(question).toHaveTextContent(devicesCopy.confirmBody('Safari · iOS'));
    expect(within(question).getByRole('button', { name: devicesCopy.cancel })).toHaveFocus();
  });

  it('shows the other logout taking no press while one logout runs', () => {
    const { onAskOthers } = renderScreen({ confirming: 'safari', ending: 'safari' });
    const all = screen.getByRole('button', { name: devicesCopy.logoutOthers });
    expect(all).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(all);
    expect(onAskOthers).not.toHaveBeenCalled();
    cleanup();

    const { onAsk } = renderScreen({ othersQuestion: 'ending' });
    const row = screen.getByRole('button', { name: `${devicesCopy.logout} (Safari · iOS)` });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(row);
    expect(onAsk).not.toHaveBeenCalled();
  });
});
