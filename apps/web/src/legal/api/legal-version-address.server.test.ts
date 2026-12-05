import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind } from '@repo/legal-contract';
import { LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS } from './legal-document.server';
import { legalLastSuccessFileName, writeLegalLastSuccess } from './legal-last-success.store';
import {
  LEGAL_VERSION_CHECK_TIMEOUT_MS,
  checkLegalVersion,
  legalVersionAddressKind,
} from './legal-version-address.server';
import { seedLegalDocumentPage } from '../test-support/legal-seed-documents';

const TERMS = LegalDocumentKind.TERMS_OF_SERVICE;
const PRIVACY = LegalDocumentKind.PRIVACY_POLICY;
const historicalPrivacy = seedLegalDocumentPage(PRIVACY, '2026-06-22')!;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'legal-version-address-'));
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(directory, { recursive: true, force: true });
});

describe('legal version address check (Proxy, #1018)', () => {
  it('names the document of each legal route and no other path', () => {
    expect(legalVersionAddressKind('/terms')).toBe(TERMS);
    expect(legalVersionAddressKind('/privacy')).toBe(PRIVACY);
    expect(legalVersionAddressKind('/terms/')).toBeNull();
    expect(legalVersionAddressKind('/main')).toBeNull();
  });

  it.each([['next'], ['2026-13-01'], [''], [['2026-06-22', '2026-11-20']]])(
    'answers missing for the malformed version %j without asking the API',
    async (version) => {
      const fetcher = vi.fn<typeof fetch>(async () => json(historicalPrivacy));

      expect(await checkLegalVersion(PRIVACY, version, { fetcher, directory })).toBe('missing');
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  // The page draws the version-not-found page without reading, so this check is what deletes the kept copy of a
  // version the API no longer has (a withdrawn version must not come back as the last version checked).
  it("answers missing for the API 404 of a version key and deletes that version's kept copy", async () => {
    const key = { endpoint: 'page', kind: TERMS, versionKey: '2026-01-01' } as const;
    await writeLegalLastSuccess(key, historicalPrivacy, new Date('2026-11-25T09:30:00.000Z'), {
      directory,
    });
    expect(readdirSync(directory)).toEqual([legalLastSuccessFileName(key)]);
    const fetcher = vi.fn<typeof fetch>(async () =>
      json({ code: 'LEGAL_DOCUMENT_VERSION_NOT_FOUND', message: 'x' }, 404),
    );

    expect(await checkLegalVersion(TERMS, '2026-01-01', { fetcher, directory })).toBe('missing');
    expect(String(fetcher.mock.calls[0]?.[0])).toMatch(
      /\/api\/legal\/documents\/TERMS_OF_SERVICE\/page\?version=2026-01-01$/u,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  it('answers published for the published version, and keeps no copy (the page keeps its own)', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(historicalPrivacy));

    expect(await checkLegalVersion(PRIVACY, '2026-06-22', { fetcher, directory })).toBe(
      'published',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(readdirSync(directory)).toEqual([]);
  });

  // Anything but the published version or that 404 is a check the API did not answer: the page answers from its
  // kept copy without asking the API again (Owner 2026-12-05).
  it.each([
    ['an API error', async () => json({ code: 'INTERNAL', message: 'x' }, 500)],
    ['another 404', async () => json({ code: 'NOT_FOUND', message: 'x' }, 404)],
    [
      'no connection',
      async () => {
        throw new TypeError('fetch failed');
      },
    ],
  ])('answers unanswered for %s, and keeps no copy', async (_case, answer) => {
    const fetcher = vi.fn<typeof fetch>(answer);

    expect(await checkLegalVersion(PRIVACY, '2026-06-22', { fetcher, directory })).toBe(
      'unanswered',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('waits for the API less than the page does, then answers unanswered', async () => {
    expect(LEGAL_VERSION_CHECK_TIMEOUT_MS).toBeLessThan(LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS);
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const answer = checkLegalVersion(TERMS, '2026-01-01', { fetcher, directory });
    await vi.advanceTimersByTimeAsync(LEGAL_VERSION_CHECK_TIMEOUT_MS);

    expect(await answer).toBe('unanswered');
  });
});
