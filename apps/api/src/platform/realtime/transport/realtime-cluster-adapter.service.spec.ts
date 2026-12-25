import type { QueryResult } from 'pg';
import { Server } from 'socket.io';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { RealtimeListenPort } from '../listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import type { RealtimePlatformSettings } from '../realtime-platform.config.js';
import { RealtimeAdapterMessageSeal } from './realtime-adapter-message-seal.js';
import { RealtimeClusterAdapterService } from './realtime-cluster-adapter.service.js';

const keyBase64 = Buffer.alloc(32, 5).toString('base64');
const emptyResult = { rows: [], rowCount: 0 } as unknown as QueryResult;

function setup() {
  const pending: { text: string; values?: unknown[]; finish: () => void }[] = [];
  const queryPool = vi.fn(
    (text: string, values?: unknown[]) =>
      new Promise<QueryResult>((resolve) => {
        pending.push({ text, values, finish: () => resolve(emptyResult) });
      }),
  );
  const listen: RealtimeListenPort = {
    channelName: (base) => base,
    subscribe: () => Promise.resolve({ unsubscribe: () => Promise.resolve() }),
  };
  const service = new RealtimeClusterAdapterService(
    listen,
    { queryPool } as unknown as PrismaService,
    { adapterMessageKeyBase64: keyBase64 } as RealtimePlatformSettings,
    new RealtimeMetricsService(),
  );
  const server = new Server();
  server.adapter(service.adapterConstructor());
  return { service, server, queryPool, pending };
}

let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => {
  await cleanup?.();
  cleanup = null;
});

/** Ends the service as module destroy does, letting every query the adapters started finish. */
function destroyAll(context: ReturnType<typeof setup>) {
  return async () => {
    const destroying = context.service.onModuleDestroy();
    for (const query of context.pending) query.finish();
    await destroying;
  };
}

describe('realtime cluster adapter service', () => {
  it('gives namespace adapters that publish sealed NOTIFYs on the adapter channel', async () => {
    const context = setup();
    const { server, pending } = context;
    cleanup = destroyAll(context);
    server.of('/x');
    await vi.waitFor(() =>
      expect(pending.some((query) => query.values?.[0] === 'socket.io#/x')).toBe(true),
    );

    const notify = pending.find((query) => query.values?.[0] === 'socket.io#/x');
    expect(notify?.text).toBe('SELECT pg_notify($1, $2)');
    const opened = new RealtimeAdapterMessageSeal(keyBase64).openText(
      'socket.io#/x',
      notify?.values?.[1] as string,
    );
    expect(opened).not.toBeNull();
    expect(JSON.parse(opened ?? '{}')).toMatchObject({ nsp: '/x' });
  });

  it('module destroy closes every namespace adapter and waits for the queries in flight', async () => {
    const { service, server, queryPool, pending } = setup();
    const adapter = server.of('/x').adapter;
    const close = vi.spyOn(adapter, 'close');
    await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0));

    let destroyed = false;
    const destroying = service.onModuleDestroy().then(() => {
      destroyed = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(close).toHaveBeenCalled();
    expect(destroyed).toBe(false);

    for (const query of pending) query.finish();
    await destroying;
    expect(destroyed).toBe(true);

    // After destroy the server's own adapter close (as `server.close()` does) publishes nothing more.
    const calls = queryPool.mock.calls.length;
    void adapter.close();
    await new Promise((resolve) => setImmediate(resolve));
    expect(close).toHaveBeenCalledTimes(2);
    expect(queryPool.mock.calls.length).toBe(calls);
  });
});
