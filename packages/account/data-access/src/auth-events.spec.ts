import { describe, expect, it, vi } from 'vitest';
import { countAuthEvents, readAuthEventPage, readSignupFunnel } from './auth-events.js';

function client(rows: unknown[] = []) {
  const read = vi.fn((_query: { values: unknown[] }) => Promise.resolve(rows));
  return {
    client: { $queryRawTyped: read } as never,
    read,
    values: () => read.mock.calls[0]?.[0].values,
  };
}

describe('auth event periods', () => {
  const period = { from: '2026-12-01', to: '2026-12-02' };
  const from = new Date('2026-11-30T15:00:00.000Z');
  const until = new Date('2026-12-02T15:00:00.000Z');

  it('reads Korea days from the first midnight until the midnight after the last day', async () => {
    const counts = client();
    await countAuthEvents(counts.client, period);
    expect(counts.values()).toEqual([from, until]);

    const page = client();
    const before = { time: new Date('2026-12-01T00:00:00.000Z'), id: 'last' };
    await readAuthEventPage(page.client, { ...period, type: 'LOGIN_FAILURE', before, limit: 50 });
    expect(page.values()).toEqual([from, until, 'LOGIN_FAILURE', before.time, 'last', 50]);
  });

  it.each(['A_LATER_TYPE', 'toString'])(
    'asks the database nothing for the unknown type %s',
    async (type) => {
      const page = client();
      await expect(
        readAuthEventPage(page.client, { ...period, type, before: null, limit: 50 }),
      ).resolves.toEqual([]);
      expect(page.read).not.toHaveBeenCalled();
    },
  );
});

describe('readSignupFunnel', () => {
  // 14:59:59.999 UTC is the last moment of a Korea day.
  it.each([
    ['2026-12-23T14:59:59.999Z', 7, '2026-12-16T15:00:00.000Z'],
    ['2026-12-23T15:00:00.000Z', 7, '2026-12-17T15:00:00.000Z'],
    ['2026-12-23T03:00:00.000Z', 30, '2026-11-23T15:00:00.000Z'],
  ])('counts today: at %s, %i days start at %s', async (measuredAt, days, first) => {
    const now = new Date(measuredAt);
    const funnel = client([{ signedUpCount: 1, emailVerifiedCount: 1, firstLoginCount: 0 }]);
    await readSignupFunnel(funnel.client, { days, now });
    expect(funnel.values()).toEqual([new Date(first), now]);
  });
});
