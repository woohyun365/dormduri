import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as SentrySdk from '@sentry/nextjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordedSentryEnvelope } from '../recording-transport';

// Vitest resolves the server entry of the SDK. These tests run the entry that ships to the browser.
vi.mock('@sentry/nextjs', async () => {
  const manifest = createRequire(import.meta.url).resolve('@sentry/nextjs/package.json');
  const browserEntry = path.join(path.dirname(manifest), 'build/cjs/index.client.js');
  return (await import(/* @vite-ignore */ pathToFileURL(browserEntry).href)) as typeof SentrySdk;
});

type SpanRecord = {
  name: string;
  attributes: Record<string, { value: unknown }>;
};
type ContainerItem = [{ type: string }, { items?: SpanRecord[] }];

const PRIVATE_VALUES = /secret|member@example|thread-42|private-data/iu;

let Sentry: typeof SentrySdk;
let recordedEnvelopes: () => readonly RecordedSentryEnvelope[];

function recordedItems(): ContainerItem[] {
  return recordedEnvelopes().flatMap((envelope) => envelope[1] as unknown as ContainerItem[]);
}

function recordedSpans(): SpanRecord[] {
  return recordedItems().flatMap(([{ type }, payload]) =>
    type === 'span' ? (payload.items ?? []) : [],
  );
}

describe('Sentry browser SDK 기록', () => {
  const requests: { url: string; headers: Headers }[] = [];

  // The SDK wraps `fetch` once, when it is first set up.
  beforeAll(() => {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(new URL(String(input), location.href), init);
      requests.push({ url: request.url, headers: request.headers });
      return Promise.resolve(new Response('{}'));
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    requests.splice(0);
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
    history.replaceState(null, '', '/main/chat/threads/thread-42?email=private-data#secret');
    vi.resetModules();
    Sentry = await import('@sentry/nextjs');
    ({ getRecordedSentryEnvelopes: recordedEnvelopes } = await import('../recording-transport'));
    const { initializeSentryClient } = await import('../client');
    expect(initializeSentryClient()).toBe(true);
  });

  afterEach(async () => {
    await Sentry.close(200);
    vi.unstubAllEnvs();
  });

  it('page load span은 route group 이름만 싣고 browser 저장소를 쓰지 않는다', async () => {
    Sentry.getActiveSpan()?.end();
    await Sentry.flush(1_000);

    const [pageload] = recordedSpans();
    expect(pageload?.name).toBe('main_chat');
    expect(pageload?.attributes['sentry.op']?.value).toBe('pageload');
    expect(pageload?.attributes['sentry.release']?.value).toBe('sha-1');
    expect(pageload?.attributes['sentry.environment']?.value).toBe('local');
    expect(pageload?.attributes['dormduri.device_class']?.value).toMatch(
      /^(mobile|tablet|desktop)$/u,
    );
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
    expect({ ...localStorage, ...sessionStorage, cookie: document.cookie }).toEqual({ cookie: '' });
  });

  it('Sentry가 접속 IP를 추정하지 않게 하고 session을 보내지 않는다', async () => {
    Sentry.captureException(new TypeError('member@example.com secret'));
    Sentry.getActiveSpan()?.end();
    await Sentry.flush(1_000);

    const items = recordedItems();
    expect(items.map(([{ type }]) => type).sort()).toEqual(['event', 'span']);
    const event = items.find(([{ type }]) => type === 'event')?.[1] as SentrySdk.ErrorEvent;
    expect(event.sdk?.settings).toMatchObject({ infer_ip: 'never' });
    expect(event.user).toEqual({ ip_address: null });
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('page load·fetch·Web Vitals 밖의 자동 span은 보내지 않는다', async () => {
    const kept = ['http.client', 'ui.webvital.lcp', 'ui.webvital.cls', 'ui.interaction.click'];
    const dropped = [
      'resource.script',
      'browser.request',
      'browser.paint',
      'ui.long_task',
      'ui.long_animation_frame',
      'mark',
      'measure',
    ];
    for (const op of [...kept, ...dropped]) {
      Sentry.startInactiveSpan({ name: `${op} /private-data`, op }).end();
    }
    Sentry.getActiveSpan()?.end();
    await Sentry.flush(1_000);

    const ops = recordedSpans().map((span) => span.attributes['sentry.op']?.value);
    expect(ops.sort()).toEqual([...kept, 'pageload'].sort());
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('FE 동작 span은 이름·결과 종류·시간만 싣고 나간다', async () => {
    Sentry.getActiveSpan()?.end();
    const { withActionSpan } = await import('../action-span');
    await withActionSpan(
      'auth.login.submit',
      async () => ({ success: false }),
      () => 'rejected',
    );
    await Sentry.flush(1_000);

    const action = recordedSpans().find(
      (span) => span.attributes['sentry.op']?.value === 'ui.action',
    );
    expect(action?.name).toBe('auth.login.submit');
    expect(action?.attributes['dormduri.outcome']?.value).toBe('rejected');
    expect(action?.attributes['sentry.segment.name']?.value).toBe('auth.login.submit');
    const sdkCommon =
      /^sentry\.(?:op|origin|release|environment|segment\.(?:id|name)|trace_lifecycle|sdk\.(?:name|version))$/u;
    const extra = Object.keys(action?.attributes ?? {}).filter(
      (key) =>
        !sdkCommon.test(key) && key !== 'dormduri.outcome' && key !== 'dormduri.device_class',
    );
    expect(extra).toEqual([]);
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('trace header는 같은 origin의 BFF 경로로만 나간다', async () => {
    await fetch('/api/chat/threads/thread-42');
    await fetch('/main/chat');
    await fetch('https://other.example.com/api/auth/login');

    const traced = requests.filter(({ headers }) => headers.has('sentry-trace'));
    expect(requests).toHaveLength(3);
    expect(traced.map(({ url }) => new URL(url).pathname)).toEqual(['/api/chat/threads/thread-42']);
    expect(traced[0]?.headers.get('baggage')).not.toMatch(/sentry-transaction/u);
  });
});
