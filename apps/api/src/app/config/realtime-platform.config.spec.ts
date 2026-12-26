import { describe, expect, it } from 'vitest';
import {
  createRealtimePlatformSettings,
  DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64,
  readRealtimeAdapterMessageKey,
  readRealtimeProxyProfile,
} from '#platform/realtime/realtime-platform.config.js';
import { API_ENV_VALIDATION_SCHEMA } from './composition/api-config.registry.js';

describe('realtime forwarding activation', () => {
  it.each([
    '',
    'loopback',
    '10.0.0.1/',
    '10.0.0.1/0x10',
    '10.0.0.1/1e1',
    '0.0.0.0/0',
    '::/0',
    '10.0.0.1,,10.0.0.2',
  ])('rejects unsupported peers %s in factory and composition', (cidrs) => {
    const env = {
      NODE_ENV: 'test',
      REALTIME_TRUST_PROXY: 'true',
      HTTP_TRUST_PROXY_CIDRS: cidrs,
    };
    expect(() => readRealtimeProxyProfile(env)).toThrow();
    expect(API_ENV_VALIDATION_SCHEMA.validate(env).error).toBeDefined();
  });
  it.each(['1', '2'])('rejects hops-only and mixed forwarding (%s)', (hops) => {
    for (const cidrs of ['', '10.0.0.2']) {
      const env = {
        NODE_ENV: 'test',
        REALTIME_TRUST_PROXY: 'true',
        HTTP_TRUST_PROXY_HOPS: hops,
        HTTP_TRUST_PROXY_CIDRS: cidrs,
      };
      expect(() => createRealtimePlatformSettings(env)).toThrow();
      expect(API_ENV_VALIDATION_SCHEMA.validate(env).error).toBeDefined();
    }
  });
  it('preserves HTTP-only legacy modes without implicitly enabling realtime', () => {
    for (const http of [{ HTTP_TRUST_PROXY_HOPS: '1' }, { HTTP_TRUST_PROXY_CIDRS: 'loopback' }]) {
      const env = { ...http, NODE_ENV: 'test', REALTIME_TRUST_PROXY: 'false' };
      expect(API_ENV_VALIDATION_SCHEMA.validate(env).error).toBeUndefined();
      expect(createRealtimePlatformSettings(env).proxyProfile.enabled).toBe(false);
    }
  });
  it('does not expose mutable origin configuration to DI consumers', () => {
    const settings = createRealtimePlatformSettings({
      REALTIME_ALLOWED_ORIGINS: 'https://api.example',
    });
    expect(settings.allowedOrigins).not.toBe(false);
    if (settings.allowedOrigins === false) throw new Error('Missing fixture origins');
    expect(Reflect.set(settings.allowedOrigins, '0', 'https://evil.example')).toBe(false);
    expect(settings.allowedOrigins).toEqual(['https://api.example']);
  });

  it('freezes explicit effective peers independent of later env changes', () => {
    const env = {
      REALTIME_TRUST_PROXY: 'true',
      HTTP_TRUST_PROXY_HOPS: '0',
      HTTP_TRUST_PROXY_CIDRS: '10.0.0.2',
    };
    const settings = createRealtimePlatformSettings(env);
    env.HTTP_TRUST_PROXY_CIDRS = '10.0.0.3';
    expect(settings.proxyProfile.isTrustedPeer('10.0.0.2')).toBe(true);
    expect(settings.proxyProfile.isTrustedPeer('10.0.0.3')).toBe(false);
    expect(Object.isFrozen(settings)).toBe(true);
    expect(Object.isFrozen(settings.proxyProfile)).toBe(true);
  });
});

describe('realtime ticket rate settings', () => {
  it('defaults the ticket user and IP budgets', () => {
    expect(createRealtimePlatformSettings({})).toMatchObject({
      ticketUserLimit: 10,
      ticketUserWindowMs: 60_000,
      ticketIpLimit: 60,
      ticketIpWindowMs: 60_000,
    });
  });

  it('reads the four REALTIME_TICKET_* keys, windows in seconds', () => {
    const env = {
      NODE_ENV: 'test',
      REALTIME_TICKET_USER_LIMIT: '3',
      REALTIME_TICKET_USER_WINDOW_SECONDS: '30',
      REALTIME_TICKET_IP_LIMIT: '7',
      REALTIME_TICKET_IP_WINDOW_SECONDS: '90',
    };
    expect(API_ENV_VALIDATION_SCHEMA.validate(env).error).toBeUndefined();
    expect(createRealtimePlatformSettings(env)).toMatchObject({
      ticketUserLimit: 3,
      ticketUserWindowMs: 30_000,
      ticketIpLimit: 7,
      ticketIpWindowMs: 90_000,
    });
  });

  it.each([
    'REALTIME_TICKET_USER_LIMIT',
    'REALTIME_TICKET_USER_WINDOW_SECONDS',
    'REALTIME_TICKET_IP_LIMIT',
    'REALTIME_TICKET_IP_WINDOW_SECONDS',
  ])('rejects %s below 1 in factory and composition', (key) => {
    const env = { NODE_ENV: 'test', [key]: '0' };
    expect(() => createRealtimePlatformSettings(env)).toThrow();
    expect(API_ENV_VALIDATION_SCHEMA.validate(env).error).toBeDefined();
  });
});

describe('realtime adapter message key', () => {
  const productionKey = Buffer.alloc(32, 7).toString('base64');

  it('uses the local key outside production and the given key in production', () => {
    expect(readRealtimeAdapterMessageKey({ NODE_ENV: 'test' })).toBe(
      DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64,
    );
    expect(
      readRealtimeAdapterMessageKey({
        NODE_ENV: 'production',
        REALTIME_ADAPTER_MESSAGE_KEY_BASE64: productionKey,
      }),
    ).toBe(productionKey);
  });

  it('refuses the local key in production, given or defaulted', () => {
    expect(() => readRealtimeAdapterMessageKey({ NODE_ENV: 'production' })).toThrow(
      'must not be the local key',
    );
    expect(() =>
      readRealtimeAdapterMessageKey({
        NODE_ENV: 'production',
        REALTIME_ADAPTER_MESSAGE_KEY_BASE64: DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64,
      }),
    ).toThrow('must not be the local key');
  });
});
