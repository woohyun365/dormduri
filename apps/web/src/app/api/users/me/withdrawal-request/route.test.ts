import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { POST as cancel } from './cancel/route';
import { POST as send } from './route';

const PATH = '/api/users/me/withdrawal-request';
const PASSWORD = 'entered-again-1';
const AUTH_TOKEN = `v1.withdrawal.${'a'.repeat(43)}`;

const post = (path: string, body?: unknown) =>
  createBffRequest(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: `auth-token=${AUTH_TOKEN}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe('withdrawal request BFF routes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends the password alone with the session of the member and answers the inquiry', async () => {
    const fetchMock = stubJsonFetch({ ticketId: 'ticket-1' }, 201);

    const response = await send(post(PATH, { password: PASSWORD }));

    expect(firstFetchInput(fetchMock)).toBe(`http://localhost:4000${PATH}`);
    const init = firstFetchInit(fetchMock);
    expect(JSON.parse(String(init.body))).toEqual({ password: PASSWORD });
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${AUTH_TOKEN}`);
    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ ticketId: 'ticket-1' });
  });

  it.each([{}, { password: '' }, { password: PASSWORD, note: 'more' }])(
    'does not send a body that is not the contract (%#)',
    async (body) => {
      const fetchMock = stubJsonFetch({ ticketId: 'ticket-1' }, 201);

      const response = await send(post(PATH, body));

      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain(PASSWORD);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    [400, { code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' }],
    [429, { code: 'AUTH_ACCOUNT_PASSWORD_THROTTLED', retryAfterSeconds: 30 }],
    [429, { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-12-31T03:00:00.000Z' }],
  ])('passes a refusal on with the time it names (%s %j)', async (status, refusal) => {
    stubJsonFetch(refusal, status);

    const response = await send(post(PATH, { password: PASSWORD }));

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject(refusal);
  });

  it('takes the request back with the session alone', async () => {
    const fetchMock = stubJsonFetch({ cancelled: true });

    const response = await cancel(post(`${PATH}/cancel`));

    expect(firstFetchInput(fetchMock)).toBe(`http://localhost:4000${PATH}/cancel`);
    expect(firstFetchInit(fetchMock).body).toBeUndefined();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ cancelled: true });
  });
});
