import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { LegalDocumentKind } from '@repo/legal-contract';
import { publishedLegalVersionRows } from '../test-support/published-legal-version-rows.js';
import { LegalPublishedVersionReader } from './legal-published-version.reader.js';

const KST_OFFSET_MS = 9 * 60 * 60 * 1_000;
const PRIVACY: LegalDocumentKind = 'PRIVACY_POLICY';
const TERMS: LegalDocumentKind = 'TERMS_OF_SERVICE';
const WINDOW_MS = 5_000;

/** A KST wall time (`YYYY-MM-DDTHH:mm:ss.sss`) as an instant. */
const kst = (wallTime: string) => new Date(Date.parse(`${wallTime}Z`) - KST_OFFSET_MS);

const versionRows = publishedLegalVersionRows((kind) => `${kind.toLowerCase()}-v1`);

/**
 * A repository whose database clock moves with the monotonic clock the test sets. `withdrawn` makes every later
 * version read find no published version, as after a withdrawal.
 */
function createReading(databaseStart: Date) {
  let monotonicMs = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => monotonicMs);
  const state = { withdrawn: false };
  const repository = {
    getDatabaseNow: vi.fn(() => Promise.resolve(new Date(databaseStart.getTime() + monotonicMs))),
    listPublishedVersions: vi.fn((kinds: readonly LegalDocumentKind[]) =>
      state.withdrawn ? Promise.resolve([]) : versionRows({ where: { kind: { in: [...kinds] } } }),
    ),
  };
  const metrics = { incrementCounter: vi.fn() };
  const readerWith = (publicReadReuseWindowMs: number) =>
    new LegalPublishedVersionReader(repository as never, metrics as never, {
      publicReadReuseWindowMs,
    });
  return {
    repository,
    metrics,
    state,
    readerWith,
    at: (milliseconds: number) => {
      monotonicMs = milliseconds;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LegalPublishedVersionReader reuse window', () => {
  it('reads the database once in the window and answers the same versions at the database time plus the monotonic time since', async () => {
    const reading = createReading(kst('2026-12-14T15:00:00.000'));
    const reader = reading.readerWith(WINDOW_MS);

    const first = await reader.read([PRIVACY], 'page');
    reading.at(4_999);
    const second = await reader.read([PRIVACY], 'page');

    expect(first.source).toBe('database');
    expect(second.source).toBe('reused');
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(1);
    expect(reading.repository.listPublishedVersions).toHaveBeenCalledTimes(1);
    expect(second.versionsOf(PRIVACY)).toEqual(first.versionsOf(PRIVACY));
    expect(second.nowOf(PRIVACY).getTime()).toBe(first.nowOf(PRIVACY).getTime() + 4_999);

    // The metric names the window answer, which the read source alert does not count.
    reader.record('page', second.source, 'ok');
    expect(reading.metrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_legal_document_reads_total',
      labels: { endpoint: 'page', source: 'reused', outcome: 'ok' },
    });

    reading.at(5_000);
    expect((await reader.read([PRIVACY], 'page')).source).toBe('database');
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(2);
  });

  it('lets concurrent requests for the same kinds wait on one database read', async () => {
    const reading = createReading(kst('2026-12-14T15:00:00.000'));
    let release: (() => void) | undefined;
    reading.repository.getDatabaseNow.mockImplementationOnce(
      () =>
        new Promise<Date>((resolve) => {
          release = () => resolve(kst('2026-12-14T15:00:00.000'));
        }),
    );
    const reader = reading.readerWith(WINDOW_MS);

    const pending = [
      reader.read([PRIVACY, TERMS], 'revision-notices'),
      reader.read([PRIVACY, TERMS], 'revision-notices'),
      reader.read([TERMS, PRIVACY], 'revision-notices'),
    ];
    await vi.waitFor(() => expect(release).toBeDefined());
    release?.();
    const answers = await Promise.all(pending);

    expect(answers.map((answer) => answer.source)).toEqual(['database', 'database', 'database']);
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(1);
    expect(reading.repository.listPublishedVersions).toHaveBeenCalledTimes(1);
    for (const answer of answers) expect(answer.versionsOf(TERMS)).toHaveLength(1);
  });

  it('falls back to memory for every request that waited on a database read that failed', async () => {
    const reading = createReading(kst('2026-12-14T15:00:00.000'));
    const reader = reading.readerWith(WINDOW_MS);
    await reader.read([PRIVACY], 'page');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    let fail: (() => void) | undefined;
    reading.repository.getDatabaseNow.mockImplementationOnce(
      () =>
        new Promise<Date>((_resolve, reject) => {
          fail = () => reject(new Error('connect ECONNREFUSED database'));
        }),
    );
    reading.at(WINDOW_MS);

    const pending = [reader.read([PRIVACY], 'page'), reader.read([PRIVACY], 'page')];
    await vi.waitFor(() => expect(fail).toBeDefined());
    fail?.();
    const answers = await Promise.all(pending);

    expect(answers.map((answer) => answer.source)).toEqual(['memory', 'memory']);
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(2);
  });

  it('forgets a failed database read, so the next request reads the database again', async () => {
    const reading = createReading(kst('2026-12-14T15:00:00.000'));
    const reader = reading.readerWith(WINDOW_MS);
    await reader.read([PRIVACY], 'page');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    reading.repository.getDatabaseNow.mockRejectedValueOnce(
      new Error('connect ECONNREFUSED database'),
    );
    reading.at(WINDOW_MS);

    expect((await reader.read([PRIVACY], 'page')).source).toBe('memory');
    const next = await reader.read([PRIVACY], 'page');

    expect(next.source).toBe('database');
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(3);
  });

  // Versions take effect and end at 00:00 KST, so a window never reaches past the next one: a withdrawal just before
  // midnight shows from the first request after it, as the version state does.
  it('ends the window at the next 00:00 KST after the database time', async () => {
    const reading = createReading(kst('2026-12-14T23:59:58.000'));
    const reader = reading.readerWith(WINDOW_MS);

    expect((await reader.read([PRIVACY], 'page')).versionsOf(PRIVACY)).toHaveLength(1);
    reading.state.withdrawn = true;
    reading.at(1_999);
    const beforeMidnight = await reader.read([PRIVACY], 'page');
    reading.at(2_000);
    const afterMidnight = await reader.read([PRIVACY], 'page');

    expect(beforeMidnight.source).toBe('reused');
    expect(beforeMidnight.versionsOf(PRIVACY)).toHaveLength(1);
    expect(afterMidnight.source).toBe('database');
    expect(afterMidnight.versionsOf(PRIVACY)).toHaveLength(0);
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(2);
  });

  it('with a window of 0 reads the database for every request, concurrent ones included', async () => {
    const reading = createReading(kst('2026-12-14T15:00:00.000'));
    const reader = reading.readerWith(0);

    await reader.read([PRIVACY], 'page');
    await reader.read([PRIVACY], 'page');
    const answers = await Promise.all([
      reader.read([PRIVACY], 'page'),
      reader.read([PRIVACY], 'page'),
    ]);

    expect(answers.map((answer) => answer.source)).toEqual(['database', 'database']);
    expect(reading.repository.getDatabaseNow).toHaveBeenCalledTimes(4);
  });
});
