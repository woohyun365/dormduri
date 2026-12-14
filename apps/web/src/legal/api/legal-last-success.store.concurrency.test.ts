import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind } from '@repo/legal-contract';
import { keepLegalLastSuccess, legalLastSuccessFileName } from './legal-last-success.store';

// The store's rename goes through this mock so a test can hold one write right after its rename.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

const key = {
  endpoint: 'page',
  kind: LegalDocumentKind.PRIVACY_POLICY,
  versionKey: 'current',
} as const;
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'legal-store-concurrency-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

const keptResponse = () =>
  (
    JSON.parse(readFileSync(join(directory, legalLastSuccessFileName(key)), 'utf8')) as {
      response: unknown;
    }
  ).response;

describe('legal last success writes of one key that overlap', () => {
  // A's rename lands first, B's write then replaces the file, and A finishes last. A must not take B's file for its own,
  // or the same response as A's would skip writing for 10 s while the file holds B's.
  it('keeps the identity of the file each write put in place', async () => {
    const { rename: actualRename } =
      await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    let renamed: (() => void) | undefined;
    const aRenamed = new Promise<void>((resolve) => {
      renamed = resolve;
    });
    let resume: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      resume = resolve;
    });
    vi.mocked(fs.rename).mockImplementationOnce(async (from, to) => {
      await actualRename(from, to);
      renamed?.();
      await held;
    });
    const responseA = { notice: 'A' };
    const responseB = { notice: 'B' };

    const a = keepLegalLastSuccess(key, responseA, new Date('2026-12-14T10:00:00.000Z'), {
      directory,
    });
    await aRenamed;
    await keepLegalLastSuccess(key, responseB, new Date('2026-12-14T10:00:00.001Z'), {
      directory,
    });
    resume?.();
    await a;
    expect(keptResponse()).toEqual(responseB);

    await keepLegalLastSuccess(key, responseA, new Date('2026-12-14T10:00:01.000Z'), {
      directory,
    });
    expect(keptResponse()).toEqual(responseA);
  });
});
