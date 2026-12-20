import type { QueryResult } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { RealtimeListenHandlers, RealtimeListenPort } from '../listen/realtime-listen.port.js';
import {
  createRealtimeAdapterPool,
  RealtimeAdapterPoolClosedError,
} from './realtime-adapter-pool.js';

/** A platform LISTEN port that routes by channel, as the real one does. */
function fakeListen() {
  const subscribers = new Map<string, Set<RealtimeListenHandlers>>();
  const unsubscribed: string[] = [];
  const subscribe = vi.fn((channel: string, handlers: RealtimeListenHandlers) => {
    const set = subscribers.get(channel) ?? new Set();
    set.add(handlers);
    subscribers.set(channel, set);
    return Promise.resolve({
      unsubscribe: () => {
        set.delete(handlers);
        unsubscribed.push(channel);
        return Promise.resolve();
      },
    });
  });
  const listen: RealtimeListenPort = { channelName: (base) => base, subscribe };
  const notify = (channel: string, payload: string) => {
    for (const handlers of subscribers.get(channel) ?? []) handlers.onNotification(payload);
  };
  return { listen, subscribe, notify, unsubscribed };
}

const emptyResult = { rows: [], rowCount: 0 } as unknown as QueryResult;

describe('realtime adapter facade pool', () => {
  it('connect() gives a view of the platform LISTEN connection that forwards adapter channels only', async () => {
    const { listen, notify } = fakeListen();
    const pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: 'socket.io#',
      query: () => Promise.resolve(emptyResult),
    });
    // Another subscriber of the same platform connection.
    const wake = vi.fn();
    await listen.subscribe('notification_wake', { onNotification: wake });

    const client = await pool.connect();
    const received = vi.fn();
    client.on('notification', received);
    await client.query('LISTEN "socket.io#/chat"');

    notify('notification_wake', '{"nsp":"/chat","uid":"x"}');
    notify('socket.io#/chat', '{"uid":"a"}');

    expect(wake).toHaveBeenCalledOnce();
    expect(received).toHaveBeenCalledExactlyOnceWith({
      channel: 'socket.io#/chat',
      payload: '{"uid":"a"}',
      processId: 0,
    });
  });

  it('the adapter client takes only LISTEN on adapter channels', async () => {
    const { listen, subscribe } = fakeListen();
    const pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: 'socket.io#',
      query: () => Promise.resolve(emptyResult),
    });
    const client = await pool.connect();

    await expect(client.query('LISTEN "notification_wake"')).rejects.toThrow(
      'only LISTEN on adapter channels',
    );
    await expect(client.query('SELECT 1')).rejects.toThrow('only LISTEN on adapter channels');
    await client.query('LISTEN "socket.io#/chat"');
    await client.query('LISTEN "socket.io#/chat"');
    expect(subscribe).toHaveBeenCalledOnce();
  });

  it('the adapter client never ends; release() stops forwarding and leaves the platform connection', async () => {
    const { listen, notify, unsubscribed } = fakeListen();
    const pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: 'socket.io#',
      query: () => Promise.resolve(emptyResult),
    });
    const client = await pool.connect();
    const received = vi.fn();
    client.on('notification', received);
    await client.query('LISTEN "socket.io#/chat"');
    expect(client.listenerCount('end')).toBe(0);

    client.release();
    await Promise.resolve();
    notify('socket.io#/chat', '{"uid":"a"}');

    expect(received).not.toHaveBeenCalled();
    expect(unsubscribed).toEqual(['socket.io#/chat']);
  });

  it('query() runs on the runtime pool; after close() it refuses and waits for queries in flight', async () => {
    const { listen } = fakeListen();
    let finish!: (result: QueryResult) => void;
    const runtimeQuery = vi.fn(
      () =>
        new Promise<QueryResult>((resolve) => {
          finish = resolve;
        }),
    );
    const pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: 'socket.io#',
      query: runtimeQuery,
    });

    const inFlight = pool.query('SELECT pg_notify($1, $2)', ['socket.io#/chat', '{}']);
    let closed = false;
    const closing = pool.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    await expect(pool.query('SELECT 1')).rejects.toBeInstanceOf(RealtimeAdapterPoolClosedError);
    await expect(pool.connect()).rejects.toBeInstanceOf(RealtimeAdapterPoolClosedError);

    finish(emptyResult);
    await closing;
    await expect(inFlight).resolves.toBe(emptyResult);
    expect(runtimeQuery).toHaveBeenCalledExactlyOnceWith('SELECT pg_notify($1, $2)', [
      'socket.io#/chat',
      '{}',
    ]);
    expect(closed).toBe(true);
  });
});
