import { describe, expect, it } from 'vitest';
import { readRealtimeProxyProfile } from '../realtime-platform.config.js';
import { resolveRealtimeRequestIp } from './realtime-request-ip.js';

describe('resolveRealtimeRequestIp', () => {
  const trusted = readRealtimeProxyProfile({
    REALTIME_TRUST_PROXY: 'true',
    HTTP_TRUST_PROXY_CIDRS: '10.0.0.2',
  });
  it.each([
    [undefined, 'unknown'],
    [{}, 'unknown'],
    [{ peerAddress: ' 127.0.0.2 ' }, '127.0.0.2'],
    [{ peerAddress: '::ffff:127.0.0.2' }, '127.0.0.2'],
    [{ peerAddress: '10.0.0.99', headers: { 'x-forwarded-for': '203.0.113.1' } }, '10.0.0.99'],
    [{ peerAddress: '10.0.0.2', headers: { 'X-Forwarded-For': '203.0.113.1' } }, '203.0.113.1'],
    [{ peerAddress: '10.0.0.2', headers: { 'x-forwarded-for': ['203.0.113.1'] } }, '10.0.0.2'],
    [
      {
        peerAddress: '10.0.0.2',
        headers: { 'x-forwarded-for': '203.0.113.1, 10.0.0.1', 'x-real-ip': '203.0.113.2' },
      },
      '10.0.0.2',
    ],
    [
      {
        peerAddress: '10.0.0.2',
        headers: { 'x-forwarded-for': '203.0.113.1', 'X-Forwarded-For': '203.0.113.2' },
      },
      '10.0.0.2',
    ],
    [{ peerAddress: null, headers: { 'x-forwarded-for': '203.0.113.1' } }, 'unknown'],
    [{ peerAddress: 'invalid', headers: { 'x-forwarded-for': '203.0.113.1' } }, 'unknown'],
  ] as const)('raw-peer-first extraction %j -> %s', (source, expected) => {
    expect(
      resolveRealtimeRequestIp(source as Parameters<typeof resolveRealtimeRequestIp>[0], trusted),
    ).toBe(expected);
  });
  it('ignores the adapter-derived identity when realtime forwarding is disabled', () => {
    const source = {
      ip: '203.0.113.10',
      peerAddress: '10.0.0.99',
      headers: { 'x-real-ip': '203.0.113.1' },
    };
    expect(resolveRealtimeRequestIp(source)).toBe('10.0.0.99');
  });
});
