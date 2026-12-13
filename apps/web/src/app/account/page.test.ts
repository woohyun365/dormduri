import { isValidElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';

// The `/account` route reads the legal revision notices per request for the arrival screen's line, as the landing
// (D-LU17). The loader and Next's request marker are mocked here (vi.mock is hoisted above the imports), and the page's
// client is a marker so this test does not import the flow (the auth boundary guard lets only the route page do that).
const request = vi.hoisted(() => ({
  loadLegalRevisionNotices: vi.fn(),
  order: [] as string[],
  arrivalClient: () => null,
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
vi.mock('@/auth/flows/account-arrival/AccountArrivalPageClient', () => ({
  default: request.arrivalClient,
}));

const { default: AccountPage } = await import('./page');

const notice: LegalRevisionNotice = {
  kind: LegalDocumentKind.TERMS_OF_SERVICE,
  versionKey: '2027-01-15',
  status: 'scheduled',
  appliesFrom: '2027-01-15',
  appliesUntil: null,
  changeSummary: '변경 요약',
  consentRequired: true,
};

async function arrivalProps() {
  const element = await AccountPage();
  expect(isValidElement(element)).toBe(true);
  expect((element as { type: unknown }).type).toBe(request.arrivalClient);
  return (element as { props: { revisionNotices?: readonly LegalRevisionNotice[] } }).props;
}

describe('account arrival route revision notices (D-LU17)', () => {
  beforeEach(() => {
    request.loadLegalRevisionNotices.mockReset();
    request.order.length = 0;
  });

  it('reads the notices at request time with a short read and passes only an API answer', async () => {
    request.loadLegalRevisionNotices.mockResolvedValue({
      status: 'published',
      data: { notices: [notice] },
    });

    expect((await arrivalProps()).revisionNotices).toEqual([notice]);
    expect(request.order).toEqual(['connection', 'loader']);
    const [options] = request.loadLegalRevisionNotices.mock.calls.at(-1) ?? [];
    expect(options).toEqual({ timeoutMs: expect.any(Number), lastSuccess: 'none' });
    expect((options as { timeoutMs: number }).timeoutMs).toBeLessThanOrEqual(500);
  });

  it('draws the arrival screen without the line when the notices cannot be read', async () => {
    request.loadLegalRevisionNotices.mockResolvedValue({ status: 'unavailable' });
    expect((await arrivalProps()).revisionNotices).toEqual([]);
  });
});
