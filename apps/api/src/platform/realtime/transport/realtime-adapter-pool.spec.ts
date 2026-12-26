import type { QueryResult } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { RealtimeListenHandlers, RealtimeListenPort } from '../listen/realtime-listen.port.js';
import { RealtimeAdapterMessageSeal } from './realtime-adapter-message-seal.js';
import {
  createRealtimeAdapterPool,
  RealtimeAdapterMessageRejectedError,
  RealtimeAdapterPoolClosedError,
  RealtimeAdapterPoolStatementError,
  type RealtimeAdapterMessageRejection,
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
const TABLE = '"SocketIoAttachment"';
const seal = new RealtimeAdapterMessageSeal(Buffer.alloc(32, 3).toString('base64'));

function facade(
  listen: RealtimeListenPort,
  query: (text: string, values?: unknown[]) => Promise<QueryResult> = () =>
    Promise.resolve(emptyResult),
) {
  const rejected: RealtimeAdapterMessageRejection[] = [];
  const pool = createRealtimeAdapterPool({
    listen,
    channelPrefix: 'socket.io#',
    attachmentTable: TABLE,
    seal,
    onRejected: (kind) => rejected.push(kind),
    query,
  });
  return { pool, rejected };
}

describe('realtime adapter facade pool', () => {
  it('connect() gives a view of the platform LISTEN connection that forwards adapter channels only', async () => {
    const { listen, notify } = fakeListen();
    const { pool, rejected } = facade(listen);
    // Another subscriber of the same platform connection.
    const wake = vi.fn();
    await listen.subscribe('notification_wake', { onNotification: wake });

    const client = await pool.connect();
    const received = vi.fn();
    client.on('notification', received);
    await client.query('LISTEN "socket.io#/chat"');

    notify('notification_wake', seal.sealText('notification_wake', '{"nsp":"/chat","uid":"x"}'));
    notify('socket.io#/chat', seal.sealText('socket.io#/chat', '{"uid":"a"}'));

    expect(wake).toHaveBeenCalledOnce();
    expect(received).toHaveBeenCalledExactlyOnceWith({
      channel: 'socket.io#/chat',
      payload: '{"uid":"a"}',
      processId: 0,
    });
    expect(rejected).toEqual([]);
  });

  it('drops and counts a NOTIFY on an adapter channel that does not open for that channel', async () => {
    const { listen, notify } = fakeListen();
    const { pool, rejected } = facade(listen);
    const client = await pool.connect();
    const received = vi.fn();
    client.on('notification', received);
    await client.query('LISTEN "socket.io#/chat"');

    // A plaintext adapter message from any database role, and a sealed one moved from another channel.
    notify('socket.io#/chat', '{"uid":"forged","type":2,"nsp":"/chat"}');
    notify('socket.io#/chat', seal.sealText('socket.io#/other', '{"uid":"a"}'));

    expect(received).not.toHaveBeenCalled();
    expect(rejected).toEqual(['notification', 'notification']);
  });

  it('the adapter client takes only LISTEN on adapter channels', async () => {
    const { listen, subscribe } = fakeListen();
    const { pool } = facade(listen);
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
    const { pool } = facade(listen);
    const client = await pool.connect();
    const received = vi.fn();
    client.on('notification', received);
    await client.query('LISTEN "socket.io#/chat"');
    expect(client.listenerCount('end')).toBe(0);

    client.release();
    await Promise.resolve();
    notify('socket.io#/chat', seal.sealText('socket.io#/chat', '{"uid":"a"}'));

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
    const { pool } = facade(listen, runtimeQuery);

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
    expect(runtimeQuery).toHaveBeenCalledOnce();
    expect(closed).toBe(true);
  });

  it('seals the NOTIFY payload with its channel before it reaches the database', async () => {
    const { listen } = fakeListen();
    const runtimeQuery = vi.fn((_text: string, _values?: unknown[]) =>
      Promise.resolve(emptyResult),
    );
    const { pool } = facade(listen, runtimeQuery);

    await pool.query('SELECT pg_notify($1, $2)', ['socket.io#/chat', '{"marker":"plain-marker"}']);

    const [text, values] = runtimeQuery.mock.calls[0] ?? [];
    const [channel, payload] = values as [string, string];
    expect(text).toBe('SELECT pg_notify($1, $2)');
    expect(channel).toBe('socket.io#/chat');
    expect(payload).not.toContain('plain-marker');
    expect(seal.openText('socket.io#/chat', payload)).toBe('{"marker":"plain-marker"}');
  });

  it('seals the attachment row it writes and opens the row it reads; a row that does not open is an error', async () => {
    const { listen } = fakeListen();
    const stored: Buffer[] = [];
    const runtimeQuery = vi.fn((text: string, values?: unknown[]) => {
      if (text.startsWith('INSERT')) {
        stored.push(values?.[0] as Buffer);
        return Promise.resolve({ rows: [{ id: 'row-1' }], rowCount: 1 } as unknown as QueryResult);
      }
      return Promise.resolve({
        rows: [{ payload: stored.shift() ?? Buffer.from('unsealed') }],
        rowCount: 1,
      } as unknown as QueryResult);
    });
    const { pool, rejected } = facade(listen, runtimeQuery);
    const message = Buffer.from('binary-marker');

    await pool.query(`INSERT INTO ${TABLE} (payload) VALUES ($1) RETURNING id;`, [message]);
    expect(stored[0]?.includes(message)).toBe(false);
    const read = await pool.query(`SELECT payload FROM ${TABLE} WHERE id = $1`, ['row-1']);
    expect((read.rows[0] as { payload: Buffer }).payload).toEqual(message);

    await expect(
      pool.query(`SELECT payload FROM ${TABLE} WHERE id = $1`, ['row-2']),
    ).rejects.toBeInstanceOf(RealtimeAdapterMessageRejectedError);
    expect(rejected).toEqual(['attachment']);
  });

  it("takes only the adapter's statements and passes its cleanup through", async () => {
    const { listen } = fakeListen();
    const runtimeQuery = vi.fn((_text: string, _values?: unknown[]) =>
      Promise.resolve(emptyResult),
    );
    const { pool } = facade(listen, runtimeQuery);
    const cleanup = `DELETE FROM ${TABLE} WHERE created_at < now() - interval '30000 milliseconds'`;

    await pool.query(cleanup);
    expect(runtimeQuery).toHaveBeenCalledExactlyOnceWith(cleanup, undefined);
    for (const [text, values] of [
      ['SELECT 1', undefined],
      ['SELECT pg_notify($1, $2)', ['notification_wake', '{}']],
      ['SELECT pg_notify($1, $2)', ['socket.io#/chat', 42]],
      [`INSERT INTO ${TABLE} (payload) VALUES ($1) RETURNING id;`, ['text']],
      [
        `DELETE FROM ${TABLE} WHERE created_at < now() - interval '1; DROP TABLE x milliseconds'`,
        undefined,
      ],
    ] as const) {
      await expect(pool.query(text, values as unknown[] | undefined)).rejects.toBeInstanceOf(
        RealtimeAdapterPoolStatementError,
      );
    }
    expect(runtimeQuery).toHaveBeenCalledOnce();
  });
});
