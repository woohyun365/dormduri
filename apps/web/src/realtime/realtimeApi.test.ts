import { realtimeConnectionFailureSignalSchema } from '@repo/shared/realtime';
import { afterEach, expect, it, vi } from 'vitest';
import { realtimeApi } from './realtimeApi';

afterEach(() => vi.unstubAllGlobals());

it('counts a failed connection without the member, and a report that fails stays quiet', () => {
  const fetchMock = vi.fn((_path: string, _init: RequestInit) => Promise.reject(new TypeError()));
  vi.stubGlobal('fetch', fetchMock);
  realtimeApi.reportFailure('CONNECT_TIMEOUT');

  const [path, init] = fetchMock.mock.calls[0] ?? [];
  expect(path).toBe('/api/realtime/connection-failures');
  expect(init).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true });
  const body: unknown = JSON.parse(String(init?.body));
  expect(realtimeConnectionFailureSignalSchema.parse(body)).toEqual({ reason: 'CONNECT_TIMEOUT' });
});
