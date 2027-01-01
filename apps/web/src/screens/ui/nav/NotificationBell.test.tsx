import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { NotificationBell, NotificationWindowFrame } from './NotificationBell';
import { NotificationWindowContext, type NotificationWindowContent } from './notificationWindow';

const Rows: NotificationWindowContent = ({ onClose }) => (
  <NotificationWindowFrame onClose={onClose}>
    <a href="#inquiry">룸메 신청이 안 보여요</a>
  </NotificationWindowFrame>
);

// jsdom applies no width, so the link of a narrow screen and the button of a wide one are both on the page.
function openPage(load = vi.fn(() => Promise.resolve(Rows))) {
  render(
    <NotificationWindowContext value={load}>
      <NotificationBell count={3} current={false} />
      <button type="button">page</button>
    </NotificationWindowContext>,
  );
  return load;
}
const bell = () => screen.getByRole('button', { name: /^알림/ });
const opened = () => screen.queryByRole('dialog', { name: activityCopy.notifications });
async function press() {
  await act(async () => fireEvent.click(bell()));
}

describe('NotificationBell', () => {
  it.each([
    [9, '9'],
    [10, '9+'],
    [128, '9+'],
  ])('shows %i unread as %s and says how many there are', (count, shown) => {
    render(<NotificationBell count={count} current={false} />);
    const link = screen.getByRole('link', { name: `알림, 안 읽은 알림 ${count}개` });
    expect(link.querySelector('[aria-hidden="true"]:not(svg)')).toHaveTextContent(
      new RegExp(`^${shown.replace('+', '\\+')}$`, 'u'),
    );
  });

  it('is a link to the notifications without a window, and on their own page', () => {
    const { rerender } = render(<NotificationBell count={3} current={false} />);
    expect(screen.getByRole('link', { name: '알림, 안 읽은 알림 3개' })).toHaveAttribute(
      'href',
      servicePaths.notifications,
    );
    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      <NotificationWindowContext value={() => Promise.resolve(Rows)}>
        <NotificationBell count={3} current />
      </NotificationWindowContext>,
    );
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the window with the focus in it, its rows and the way to all of them', async () => {
    const load = openPage();
    expect(load).not.toHaveBeenCalled();
    expect(bell()).toHaveAccessibleName('알림, 안 읽은 알림 3개');
    expect(bell()).toHaveAttribute('aria-expanded', 'false');
    await press();

    const window = opened();
    expect(window).toHaveFocus();
    expect(bell()).toHaveAttribute('aria-expanded', 'true');
    expect(bell()).toHaveAttribute('aria-controls', window?.id);
    expect(within(window!).getByText('룸메 신청이 안 보여요')).toBeInTheDocument();
    expect(within(window!).getByRole('link', { name: activityCopy.window.all })).toHaveAttribute(
      'href',
      servicePaths.notifications,
    );

    await press();
    expect(opened()).toBeNull();
    await press();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Esc', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
    ['the close button', () => fireEvent.click(screen.getByText(activityCopy.window.close))],
    ['a row', () => fireEvent.click(screen.getByText('룸메 신청이 안 보여요'))],
  ])('closes with %s and gives the focus back to the bell', async (_, close) => {
    openPage();
    await press();
    close();

    expect(opened()).toBeNull();
    expect(bell()).toHaveFocus();
  });

  it('closes with a press outside or the focus moved on, and leaves the focus there', async () => {
    openPage();
    const outside = screen.getByRole('button', { name: 'page' });
    await press();
    fireEvent.pointerDown(within(opened()!).getByText(activityCopy.notifications));
    expect(opened()).toBeInTheDocument();
    fireEvent.pointerDown(outside);
    expect(opened()).toBeNull();
    expect(bell()).not.toHaveFocus();

    await press();
    act(() => outside.focus());
    expect(opened()).toBeNull();
    expect(outside).toHaveFocus();
  });

  it('stays open for a row opened in a new tab', async () => {
    openPage();
    await press();
    fireEvent.click(screen.getByText('룸메 신청이 안 보여요'), { metaKey: true });
    expect(opened()).toBeInTheDocument();
  });

  it('says that the window could not be read, and reads it again', async () => {
    const load = vi.fn(() => Promise.resolve(Rows));
    load.mockRejectedValueOnce(new Error('offline'));
    openPage(load);
    await press();
    expect(screen.getByText(activityCopy.window.load.failed.title)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: activityCopy.window.load.failed.retry }));
    expect(opened()).toHaveFocus();
    await waitFor(() => expect(screen.getByText('룸메 신청이 안 보여요')).toBeInTheDocument());
  });
});
