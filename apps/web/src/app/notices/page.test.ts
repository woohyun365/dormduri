import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';

// The `/notices` route reads the legal revision notices per request, as the arrival route does (Owner NCR-Q11), and gives
// its controller the kind in the address and whether a login may be there.
const request = vi.hoisted(() => ({
  loadLegalRevisionNotices: vi.fn(),
  order: [] as string[],
  client: () => null,
}));
vi.mock('@/legal/api/legal-document.server', () => ({
  loadLegalRevisionNotices: (...args: unknown[]) => {
    request.order.push('loader');
    return request.loadLegalRevisionNotices(...args);
  },
}));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: async () => {
    request.order.push('connection');
  },
}));
vi.mock('@/support/server/mayBeSignedIn', () => ({ mayBeSignedIn: async () => true }));
vi.mock('@/notices/NoticesPageClient', () => ({ default: request.client }));

const { default: NoticesPage } = await import('./page');

const notice: LegalRevisionNotice = {
  kind: LegalDocumentKind.TERMS_OF_SERVICE,
  versionKey: '2027-01-15',
  status: 'scheduled',
  appliesFrom: '2027-01-15',
  appliesUntil: null,
  changeSummary: '변경 요약',
  consentRequired: true,
};

async function clientProps(severity?: string | string[]) {
  const element = await NoticesPage({ searchParams: Promise.resolve({ severity }) });
  expect(isValidElement(element)).toBe(true);
  expect((element as { type: unknown }).type).toBe(request.client);
  return (element as { props: Record<string, unknown> }).props;
}

describe('notice list route', () => {
  beforeEach(() => {
    request.loadLegalRevisionNotices.mockReset();
    request.order.length = 0;
  });

  it('reads the announced versions at request time with a short read', async () => {
    request.loadLegalRevisionNotices.mockResolvedValue({
      status: 'published',
      data: { notices: [notice] },
    });
    expect((await clientProps()).revisionNotices).toEqual([notice]);
    expect(request.order).toEqual(['connection', 'loader']);
    expect(request.loadLegalRevisionNotices).toHaveBeenCalledWith({
      timeoutMs: 500,
      lastSuccess: 'none',
    });
  });

  it.each([
    ['none is announced', { status: 'published', data: { notices: [] } }],
    ['they cannot be read', { status: 'unavailable' }],
  ])('has no line when %s', async (_name, answer) => {
    request.loadLegalRevisionNotices.mockResolvedValue(answer);
    expect((await clientProps()).revisionNotices).toEqual([]);
  });

  it('passes the kind of the address and drops one the contract does not have', async () => {
    request.loadLegalRevisionNotices.mockResolvedValue({ status: 'unavailable' });
    expect(await clientProps('CRITICAL')).toMatchObject({
      severity: 'CRITICAL',
      mayBeSignedIn: true,
    });
    expect((await clientProps('nope')).severity).toBeNull();
    expect((await clientProps(['INFO', 'WARNING'])).severity).toBeNull();
  });
});
