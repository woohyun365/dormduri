import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as SentrySdk from '@sentry/nextjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Vitest resolves the server entry of the SDK. These tests run the entry that ships to the browser.
vi.mock('@sentry/nextjs', async () => {
  const manifest = createRequire(import.meta.url).resolve('@sentry/nextjs/package.json');
  const browserEntry = path.join(path.dirname(manifest), 'build/cjs/index.client.js');
  return (await import(/* @vite-ignore */ pathToFileURL(browserEntry).href)) as typeof SentrySdk;
});

const RENDER_TRACE = '1234567890abcdef1234567890abcdef';

let Sentry: typeof SentrySdk;

async function openPage(address: string): Promise<string | undefined> {
  history.replaceState(null, '', address);
  document.head.innerHTML = `
    <meta name="sentry-trace" content="${RENDER_TRACE}-1234567890abcdef-1">
    <meta name="baggage" content="sentry-trace_id=${RENDER_TRACE},sentry-sampled=true">`;
  vi.resetModules();
  Sentry = await import('@sentry/nextjs');
  const { initializeSentryClient } = await import('../client');
  expect(initializeSentryClient()).toBe(true);
  return Sentry.getActiveSpan()?.spanContext().traceId;
}

describe('저장해 두고 내는 화면의 trace 번호', () => {
  beforeEach(() => {
    for (const [key, value] of Object.entries({
      NODE_ENV: 'test',
      NEXT_PUBLIC_SENTRY_LOCAL_RECORDING: '1',
      NEXT_PUBLIC_SENTRY_RUNTIME_ERRORS_ENABLED: '1',
      NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED: '1',
      NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: '1',
      NEXT_PUBLIC_WEB_RELEASE: 'sha-1',
    })) {
      vi.stubEnv(key, value);
    }
  });

  afterEach(async () => {
    // The SDK outlives `resetModules`, so a page load left open would still be the active one in the next test.
    Sentry.getActiveSpan()?.end();
    await Sentry.close(200);
    document.head.innerHTML = '';
    vi.unstubAllEnvs();
  });

  it.each(['/', '/?utm_source=poster', '/privacy', '/terms'])(
    '%s 방문은 HTML에 적힌 번호를 이어받지 않고 자기 번호로 시작한다',
    async (address) => {
      const trace = await openPage(address);

      expect(trace).toMatch(/^[0-9a-f]{32}$/u);
      expect(trace).not.toBe(RENDER_TRACE);
    },
  );

  it.each(['/support', '/privacy/versions'])(
    '%s 방문은 그 요청을 그린 번호를 이어받는다',
    async (address) => {
      expect(await openPage(address)).toBe(RENDER_TRACE);
    },
  );
});
