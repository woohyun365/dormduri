import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind } from '@repo/legal-contract';
import { LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS } from './legal-document.server';
import {
  LEGAL_VERSION_CHECK_TIMEOUT_MS,
  isMissingLegalVersion,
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

      expect(await isMissingLegalVersion(PRIVACY, version, { fetcher, directory })).toBe(true);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('answers missing for the API 404 of a version key, and keeps nothing', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      json({ code: 'LEGAL_DOCUMENT_VERSION_NOT_FOUND', message: 'x' }, 404),
    );

    expect(await isMissingLegalVersion(TERMS, '2026-01-01', { fetcher, directory })).toBe(true);
    expect(String(fetcher.mock.calls[0]?.[0])).toMatch(
      /\/api\/legal\/documents\/TERMS_OF_SERVICE\/page\?version=2026-01-01$/u,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  // Anything but that 404 leaves the answer to the page: the published version, an API error, another 404, no
  // connection. The published answer is not kept here; the page keeps its own.
  it.each([
    ['the published version', async () => json(historicalPrivacy)],
    ['an API error', async () => json({ code: 'INTERNAL', message: 'x' }, 500)],
    ['another 404', async () => json({ code: 'NOT_FOUND', message: 'x' }, 404)],
    [
      'no connection',
      async () => {
        throw new TypeError('fetch failed');
      },
    ],
  ])('does not answer missing for %s', async (_case, answer) => {
    const fetcher = vi.fn<typeof fetch>(answer);

    expect(await isMissingLegalVersion(PRIVACY, '2026-06-22', { fetcher, directory })).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('waits for the API less than the page does, then leaves the answer to the page', async () => {
    expect(LEGAL_VERSION_CHECK_TIMEOUT_MS).toBeLessThan(LEGAL_DOCUMENT_REQUEST_TIMEOUT_MS);
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const answer = isMissingLegalVersion(TERMS, '2026-01-01', { fetcher, directory });
    await vi.advanceTimersByTimeAsync(LEGAL_VERSION_CHECK_TIMEOUT_MS);

    expect(await answer).toBe(false);
  });
});
