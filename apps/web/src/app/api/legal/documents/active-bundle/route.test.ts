import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, firstFetchInput, stubJsonFetch } from '@/test/bff-route';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { GET } from './route';

const measured = vi.hoisted(() => vi.fn());
vi.mock('@/app/api/_bff/reliability', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/api/_bff/reliability')>();
  return {
    ...actual,
    startBffReliabilityMeasurement: (
      input: Parameters<typeof actual.startBffReliabilityMeasurement>[0],
    ) => ({ ...actual.startBffReliabilityMeasurement(input), complete: measured }),
  };
});

const ACTIVE_BUNDLE = seedActiveLegalDocumentsBundle();

describe('active legal documents bundle BFF route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('public active bundle만 upstream API로 전달하고 auth cookie는 전달하지 않는다', async () => {
    const fetchMock = stubJsonFetch(ACTIVE_BUNDLE);
    const request = createBffRequest('/api/legal/documents/active-bundle', {
      headers: {
        Cookie: 'auth-token=caller-token',
        Authorization: 'Bearer caller-token',
        'x-forwarded-for': '203.0.113.10',
      },
    });

    const response = await GET(request);

    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/legal/documents/active-bundle',
    );
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: expect.objectContaining({ Accept: 'application/json' }),
      }),
    );
    expect(firstFetchInit(fetchMock).headers).toEqual(
      expect.not.objectContaining({ Authorization: expect.any(String) }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      termsOfService: { id: ACTIVE_BUNDLE.termsOfService.id },
    });
  });

  // The API counts requests per client IP. The BFF passes the one address the public edge wrote, so a burst behind one
  // address is limited as that address and not as the Web container.
  it.each([
    ['203.0.113.10', '203.0.113.10'],
    ['2001:0DB8:0:0:0:0:0:1', '2001:db8::1'],
    ['203.0.113.10, 198.51.100.1', null],
  ])(
    'passes the edge client address %j to the API as %j and never x-real-ip',
    async (incoming, forwarded) => {
      const fetchMock = stubJsonFetch(ACTIVE_BUNDLE);
      const request = createBffRequest('/api/legal/documents/active-bundle', {
        headers: { 'x-forwarded-for': incoming, 'x-real-ip': '198.51.100.5' },
      });

      expect((await GET(request)).status).toBe(200);

      const headers = new Headers(firstFetchInit(fetchMock).headers);
      expect(headers.get('x-forwarded-for')).toBe(forwarded);
      expect(headers.has('x-real-ip')).toBe(false);
    },
  );

  it('upstream invalid bundle은 raw body 없이 safe error로 변환한다', async () => {
    stubJsonFetch({ termsOfService: { id: 'incomplete' }, secret: 'must-not-leak' });
    const request = createBffRequest('/api/legal/documents/active-bundle');

    const response = await GET(request);

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'LEGAL_DOCUMENT_BUNDLE_UPSTREAM_INVALID',
    });
  });

  it('upstream error status는 public unavailable response로 변환한다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ secret: 'must-not-leak' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    const request = createBffRequest('/api/legal/documents/active-bundle');

    const response = await GET(request);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      success: false,
      code: 'LEGAL_DOCUMENT_BUNDLE_UPSTREAM_UNAVAILABLE',
    });
  });

  it.each([
    ['the service did not answer', () => Promise.reject(new TypeError('fetch failed')), 503],
    ['the service failed', () => Promise.resolve(new Response('{}', { status: 500 })), 503],
    ['the documents were not whole', () => Promise.resolve(Response.json({})), 502],
  ])('measures the status it answers with when %s', async (_name, answer, status) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    measured.mockClear();
    const response = await GET(createBffRequest('/api/legal/documents/active-bundle'));
    expect(response.status).toBe(status);
    expect(measured).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status }));
  });
});
