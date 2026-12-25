import { Module, type INestApplicationContext, type OnApplicationShutdown } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listenToProcessSignals } from './hand-over-signal.js';

const shutdown = vi.fn();

@Module({})
class SignalModule implements OnApplicationShutdown {
  onApplicationShutdown(signal?: string) {
    shutdown(signal);
  }
}

describe('listenToProcessSignals', () => {
  let app: INestApplicationContext;
  const handOver = vi.fn(() => Promise.resolve());
  const kill = vi.fn<typeof process.kill>(() => true);
  const listenersBefore = new Map<string, unknown[]>();
  const signals = ['SIGUSR2', 'SIGTERM', 'SIGINT'] as const;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(process, 'kill').mockImplementation(kill);
    for (const signal of signals) listenersBefore.set(signal, process.listeners(signal));
    app = await NestFactory.createApplicationContext(SignalModule, { logger: false });
    listenToProcessSignals(app, { handOver });
  });

  afterEach(async () => {
    await app.close();
    for (const signal of signals)
      for (const listener of process.listeners(signal))
        if (!listenersBefore.get(signal)?.includes(listener))
          process.removeListener(signal, listener);
    vi.restoreAllMocks();
  });

  it('keeps the API running when a deploy asks for the hand-over', async () => {
    process.emit('SIGUSR2', 'SIGUSR2');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(handOver).toHaveBeenCalledOnce();
    expect(shutdown).not.toHaveBeenCalled();
    expect(kill).not.toHaveBeenCalled();
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('still shuts the API down on %s', async (signal) => {
    process.emit(signal, signal);

    await vi.waitFor(() => expect(kill).toHaveBeenCalledWith(process.pid, signal));
    expect(shutdown).toHaveBeenCalledExactlyOnceWith(signal);
    expect(handOver).not.toHaveBeenCalled();
  });
});
