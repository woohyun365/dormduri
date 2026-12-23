import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeCaseOperator, authEventList, daily30 } from '@/ui/__stories__/user-fixtures';

// The counts take longer than the list, so the page sends the list first and the counts when they come (rendered as the
// server streams it).

const fakes = vi.hoisted(() => ({
  read: vi.fn<(path: string) => Promise<unknown>>(),
  Unavailable: class extends Error {},
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/server/backoffice-read', () => ({ readBackoffice: fakes.read }));
vi.mock('@/server/session', () => ({
  requireFullSession: () => Promise.resolve(activeCaseOperator),
  hasPermission: () => true,
  BackofficeUnavailableError: fakes.Unavailable,
}));
const { default: AuthEventsPage } = await import('./page');

/** The page's HTML in the order the server sends it. */
async function stream(counts: Promise<unknown>) {
  fakes.read.mockImplementation((path) =>
    path === '/users/auth-events' ? Promise.resolve({ kind: 'ok', data: authEventList }) : counts,
  );
  const page = await AuthEventsPage({ searchParams: Promise.resolve({ days: '30' }) });
  // React holds everything back until it knows the document's `<body>`, which the root layout gives the page.
  const html = await renderToReadableStream(
    createElement('html', null, createElement('body', null, page)),
  );
  const reader = html.getReader();
  const decoder = new TextDecoder();
  const first = decoder.decode((await reader.read()).value);
  return {
    first,
    async rest() {
      let text = '';
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        text += decoder.decode(part.value);
      }
      return text;
    },
  };
}

afterEach(() => {
  fakes.read.mockReset();
});

describe('/users/auth-events', () => {
  it('sends the list while the counts are still being made', async () => {
    let finish: (counts: unknown) => void = () => undefined;
    const page = await stream(new Promise((resolve) => (finish = resolve)));
    expect(page.first).toContain('사건 목록');
    expect(page.first).toContain('집계하는 중입니다.');
    expect(page.first).not.toContain('종류마다의 합계');
    finish({ kind: 'ok', data: daily30 });
    const counts = await page.rest();
    expect(counts).toContain('종류마다의 합계');
    // The browser draws the charts: from the server their inline sizes would break the content security policy.
    expect(counts).toContain('class="h-44"></div>');
  });

  it.each([
    ['cannot be used', () => Promise.reject(new fakes.Unavailable())],
    ['are refused', () => Promise.resolve({ kind: 'forbidden' })],
  ])('keeps the list when the counts %s', async (_, counts) => {
    const page = await stream(counts());
    const all = page.first + (await page.rest());
    expect(all).toContain('사건 목록');
    expect(all).toContain('날짜별 수를 지금 읽지 못했습니다.');
  });
});
