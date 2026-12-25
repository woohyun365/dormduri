import { registerAs } from '@nestjs/config';
import { readBooleanEnv, readNumberEnv, readStringEnv } from '../config/environment/env.helpers.js';
import { readHttpTrustProxy } from '../platform/http/http.config.js';
import { compileTrustedProxyPeers } from '../platform/http/trusted-proxy-peer.js';

export const REALTIME_ALLOWED_ORIGINS_ENV = 'REALTIME_ALLOWED_ORIGINS';
export const REALTIME_TRUST_PROXY_ENV = 'REALTIME_TRUST_PROXY';
export const REALTIME_ADAPTER_MESSAGE_KEY_ENV = 'REALTIME_ADAPTER_MESSAGE_KEY_BASE64';
/** The local and test key: 32 bytes, so every instance of a local cluster opens the others' messages. */
export const DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64 =
  'bG9jYWwtcmVhbHRpbWUtYWRhcHRlci1tZXNzYWdlLWs=';

export const DEFAULT_REALTIME_TICKET_USER_LIMIT = 10;
export const DEFAULT_REALTIME_TICKET_USER_WINDOW_SECONDS = 60;
export const DEFAULT_REALTIME_TICKET_IP_LIMIT = 60;
export const DEFAULT_REALTIME_TICKET_IP_WINDOW_SECONDS = 60;
export const DEFAULT_REALTIME_WS_CONNECT_IP_LIMIT = 30;
export const DEFAULT_REALTIME_WS_CONNECT_IP_WINDOW_SECONDS = 60;
export const DEFAULT_REALTIME_WS_CONNECT_USER_LIMIT = 10;
export const DEFAULT_REALTIME_WS_CONNECT_USER_WINDOW_SECONDS = 60;
export const DEFAULT_REALTIME_WS_CONCURRENT_USER_LIMIT = 5;

export type RealtimeAllowedOrigins = readonly string[] | false;

export type RealtimeProxyProfile = Readonly<{
  enabled: boolean;
  peers: readonly string[];
  isTrustedPeer: (value: unknown) => boolean;
}>;

export function readRealtimeAllowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] | false {
  const raw = env[REALTIME_ALLOWED_ORIGINS_ENV]?.trim();
  if (!raw) {
    return false;
  }

  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return origins.length > 0 ? origins : false;
}

export function readRealtimeTrustProxy(env: NodeJS.ProcessEnv = process.env): boolean {
  return readBooleanEnv(env, REALTIME_TRUST_PROXY_ENV, false);
}

export function readRealtimeProxyProfile(
  env: NodeJS.ProcessEnv = process.env,
): RealtimeProxyProfile {
  if (!readRealtimeTrustProxy(env)) {
    return Object.freeze({ enabled: false, peers: Object.freeze([]), isTrustedPeer: () => false });
  }
  const httpTrust = readHttpTrustProxy(env);
  if (!Array.isArray(httpTrust)) {
    throw new Error(
      '[config] Realtime forwarding requires HTTP_TRUST_PROXY_CIDRS and HTTP_TRUST_PROXY_HOPS=0.',
    );
  }
  // Validate original tokens: the HTTP-only parser intentionally permits legacy presets/grammar.
  const matcher = compileTrustedProxyPeers((env.HTTP_TRUST_PROXY_CIDRS ?? '').split(','));
  return Object.freeze({ enabled: true, ...matcher });
}

/** The adapter message key; production refuses the local key, which the env schema cannot tell from a real one. */
export function readRealtimeAdapterMessageKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = readStringEnv(
    env,
    REALTIME_ADAPTER_MESSAGE_KEY_ENV,
    DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64,
  );
  if (
    env.NODE_ENV?.trim() === 'production' &&
    key === DEFAULT_REALTIME_ADAPTER_MESSAGE_KEY_BASE64
  ) {
    throw new Error(
      `[config] ${REALTIME_ADAPTER_MESSAGE_KEY_ENV} must not be the local key in production.`,
    );
  }
  return key;
}

export function createRealtimePlatformSettings(env: NodeJS.ProcessEnv = process.env) {
  const origins = readRealtimeAllowedOrigins(env);
  return Object.freeze({
    allowedOrigins: origins === false ? false : Object.freeze(origins),
    proxyProfile: readRealtimeProxyProfile(env),
    adapterMessageKeyBase64: readRealtimeAdapterMessageKey(env),
    ticketUserLimit: readNumberEnv(
      env,
      'REALTIME_TICKET_USER_LIMIT',
      DEFAULT_REALTIME_TICKET_USER_LIMIT,
      { min: 1 },
    ),
    ticketUserWindowMs:
      readNumberEnv(
        env,
        'REALTIME_TICKET_USER_WINDOW_SECONDS',
        DEFAULT_REALTIME_TICKET_USER_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    ticketIpLimit: readNumberEnv(
      env,
      'REALTIME_TICKET_IP_LIMIT',
      DEFAULT_REALTIME_TICKET_IP_LIMIT,
      {
        min: 1,
      },
    ),
    ticketIpWindowMs:
      readNumberEnv(
        env,
        'REALTIME_TICKET_IP_WINDOW_SECONDS',
        DEFAULT_REALTIME_TICKET_IP_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    wsConnectIpLimit: readNumberEnv(
      env,
      'REALTIME_WS_CONNECT_IP_LIMIT',
      DEFAULT_REALTIME_WS_CONNECT_IP_LIMIT,
      { min: 1 },
    ),
    wsConnectIpWindowMs:
      readNumberEnv(
        env,
        'REALTIME_WS_CONNECT_IP_WINDOW_SECONDS',
        DEFAULT_REALTIME_WS_CONNECT_IP_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    wsConnectUserLimit: readNumberEnv(
      env,
      'REALTIME_WS_CONNECT_USER_LIMIT',
      DEFAULT_REALTIME_WS_CONNECT_USER_LIMIT,
      { min: 1 },
    ),
    wsConnectUserWindowMs:
      readNumberEnv(
        env,
        'REALTIME_WS_CONNECT_USER_WINDOW_SECONDS',
        DEFAULT_REALTIME_WS_CONNECT_USER_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    wsConcurrentUserLimit: readNumberEnv(
      env,
      'REALTIME_WS_CONCURRENT_USER_LIMIT',
      DEFAULT_REALTIME_WS_CONCURRENT_USER_LIMIT,
      { min: 1 },
    ),
  });
}

export type RealtimePlatformSettings = ReturnType<typeof createRealtimePlatformSettings>;

export default registerAs('realtimePlatform', () => createRealtimePlatformSettings());
