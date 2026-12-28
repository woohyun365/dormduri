import {
  REALTIME_DISCONNECT_EVENT,
  realtimeDisconnectEventSchema,
  realtimeDisconnectReasonSchema,
} from '@repo/shared/realtime';
import { settingsCopy } from '@web/screens/settings/model/settingsCopy';
import { servicePaths } from '@web/screens/ui/model/servicePaths';
import { loginOnScreen } from '../support/auth-accounts';
import { createOpsMember } from '../support/ops-members';
import {
  openRealtime,
  realtimeEvents,
  requestTicket,
  waitForTicketsUsed,
} from '../support/ops-realtime';
import { expect, test } from '../support/ops-recording';
import { USER_WEB_URL } from '../support/ports';

/**
 * A signed-in member's browser holds a realtime connection through the Origin
 * check and ticket production uses, and the server ends it when the session ends. The connection is on a second tab that
 * never navigates, and the logout is on the first, so a closed socket means the server closed it.
 */
test('the server ends a member connection when the member logs out in another tab', async ({
  openRecordedContext,
}) => {
  const member = createOpsMember('realtime');
  const context = await openRecordedContext('member', { baseURL: USER_WEB_URL });
  const account = await context.newPage();
  await loginOnScreen(account, member);
  await expect(account).toHaveURL(/\/account$/u);

  const connected = await context.newPage();
  await connected.goto('/privacy');
  const sockets: string[] = [];
  connected.on('websocket', (socket) => {
    const { host, pathname } = new URL(socket.url());
    sockets.push(`${host}${pathname}`);
  });
  const socketOrigin = await openRealtime(connected, '/notifications');
  await expect.poll(() => realtimeEvents(connected)).toEqual([{ event: 'connect' }]);
  expect(sockets).toEqual([`${new URL(socketOrigin).host}/socket.io/`]);
  await waitForTicketsUsed(member.email);

  await account.goto(servicePaths.settings);
  await account.getByRole('button', { name: settingsCopy.logout, exact: true }).click();
  await expect.poll(async () => (await realtimeEvents(connected)).length).toBe(3);
  const [, told, closed] = await realtimeEvents(connected);
  expect(told!.event).toBe(REALTIME_DISCONNECT_EVENT);
  expect(realtimeDisconnectEventSchema.parse(told!.payload).reason).toBe(
    realtimeDisconnectReasonSchema.enum.SESSION_ENDED,
  );
  expect(closed).toEqual({ event: 'disconnect', payload: 'io server disconnect' });
  expect((await requestTicket(connected)).status).toBe(401);
});
