import { registerAs } from '@nestjs/config';
import { readBooleanEnv, readNumberEnv } from '../../config/environment/env.helpers.js';

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';

export const DEFAULT_CHAT_REALTIME_DISPATCHER_ENABLED = nodeEnv !== 'test';
export const DEFAULT_CHAT_REALTIME_DISPATCHER_INTERVAL_MS = 1_000;
export const DEFAULT_CHAT_REALTIME_DISPATCHER_BATCH_SIZE = 50;
export const DEFAULT_CHAT_REALTIME_DISPATCHER_CLAIM_LEASE_MS = 30_000;
export const DEFAULT_CHAT_REALTIME_DISPATCHER_RETRY_BASE_MS = 1_000;
export const DEFAULT_CHAT_REALTIME_DISPATCHER_RETRY_MAX_MS = 60_000;
export const DEFAULT_CHAT_REALTIME_MESSAGE_USER_LIMIT = 30;
export const DEFAULT_CHAT_REALTIME_MESSAGE_USER_WINDOW_SECONDS = 60;
export const DEFAULT_CHAT_REALTIME_MESSAGE_PAIR_LIMIT = 20;
export const DEFAULT_CHAT_REALTIME_MESSAGE_PAIR_WINDOW_SECONDS = 60;
export const DEFAULT_CHAT_REALTIME_MESSAGE_BURST_LIMIT = 5;
export const DEFAULT_CHAT_REALTIME_MESSAGE_BURST_WINDOW_SECONDS = 10;
export const DEFAULT_CHAT_REALTIME_TICKET_USER_LIMIT = 10;
export const DEFAULT_CHAT_REALTIME_TICKET_USER_WINDOW_SECONDS = 60;
export const DEFAULT_CHAT_REALTIME_TICKET_IP_LIMIT = 60;
export const DEFAULT_CHAT_REALTIME_TICKET_IP_WINDOW_SECONDS = 60;
export const DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_LIMIT = 60;
export const DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_WINDOW_SECONDS = 60;
export const DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_LIMIT = 10;
export const DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_WINDOW_SECONDS = 60;

export function createChatRealtimeSettings(env: NodeJS.ProcessEnv = process.env) {
  return Object.freeze({
    dispatcherEnabled: readBooleanEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_ENABLED',
      DEFAULT_CHAT_REALTIME_DISPATCHER_ENABLED,
    ),
    dispatcherIntervalMs: readNumberEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_INTERVAL_MS',
      DEFAULT_CHAT_REALTIME_DISPATCHER_INTERVAL_MS,
      { min: 100 },
    ),
    dispatcherBatchSize: readNumberEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_BATCH_SIZE',
      DEFAULT_CHAT_REALTIME_DISPATCHER_BATCH_SIZE,
      { min: 1 },
    ),
    dispatcherClaimLeaseMs: readNumberEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_CLAIM_LEASE_MS',
      DEFAULT_CHAT_REALTIME_DISPATCHER_CLAIM_LEASE_MS,
      { min: 1_000 },
    ),
    dispatcherRetryBaseMs: readNumberEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_RETRY_BASE_MS',
      DEFAULT_CHAT_REALTIME_DISPATCHER_RETRY_BASE_MS,
      { min: 100 },
    ),
    dispatcherRetryMaxMs: readNumberEnv(
      env,
      'CHAT_REALTIME_DISPATCHER_RETRY_MAX_MS',
      DEFAULT_CHAT_REALTIME_DISPATCHER_RETRY_MAX_MS,
      { min: 1_000 },
    ),

    messageUserLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_MESSAGE_USER_LIMIT',
      DEFAULT_CHAT_REALTIME_MESSAGE_USER_LIMIT,
      { min: 1 },
    ),
    messageUserWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_MESSAGE_USER_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_MESSAGE_USER_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    messagePairLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_MESSAGE_PAIR_LIMIT',
      DEFAULT_CHAT_REALTIME_MESSAGE_PAIR_LIMIT,
      { min: 1 },
    ),
    messagePairWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_MESSAGE_PAIR_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_MESSAGE_PAIR_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    messageBurstLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_MESSAGE_BURST_LIMIT',
      DEFAULT_CHAT_REALTIME_MESSAGE_BURST_LIMIT,
      { min: 1 },
    ),
    messageBurstWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_MESSAGE_BURST_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_MESSAGE_BURST_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    ticketUserLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_TICKET_USER_LIMIT',
      DEFAULT_CHAT_REALTIME_TICKET_USER_LIMIT,
      { min: 1 },
    ),
    ticketUserWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_TICKET_USER_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_TICKET_USER_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    ticketIpLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_TICKET_IP_LIMIT',
      DEFAULT_CHAT_REALTIME_TICKET_IP_LIMIT,
      { min: 1 },
    ),
    ticketIpWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_TICKET_IP_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_TICKET_IP_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    wsSubscribeSocketLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_LIMIT',
      DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_LIMIT,
      { min: 1 },
    ),
    wsSubscribeSocketWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_SOCKET_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
    wsSubscribeFailureLimit: readNumberEnv(
      env,
      'CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_LIMIT',
      DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_LIMIT,
      { min: 1 },
    ),
    wsSubscribeFailureWindowMs:
      readNumberEnv(
        env,
        'CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_WINDOW_SECONDS',
        DEFAULT_CHAT_REALTIME_WS_SUBSCRIBE_FAILURE_WINDOW_SECONDS,
        { min: 1 },
      ) * 1_000,
  });
}

export default registerAs('chatRealtime', () => createChatRealtimeSettings());
