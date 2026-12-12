import { describe, expect, it } from 'vitest';
import { scrubSentrySpan, type StreamedSpan } from '../span-privacy';

function span(input: Partial<StreamedSpan> = {}): StreamedSpan {
  return {
    trace_id: 'b'.repeat(32),
    span_id: 'a'.repeat(16),
    parent_span_id: 'c'.repeat(16),
    start_timestamp: 1,
    end_timestamp: 2,
    name: 'raw name',
    is_segment: false,
    status: 'ok',
    attributes: {},
    ...input,
  };
}

const PRIVATE_PATH = '/main/chat/threads/thread-42';

describe('Sentry span 허용 목록', () => {
  it('SDK 공통 값과 Web Vitals 값은 남기고 DOM 경로·주소·user·scope attribute는 버린다', () => {
    const common = {
      'sentry.op': 'ui.webvital.lcp',
      'sentry.origin': 'auto.ui.browser.lcp',
      'sentry.release': 'sha-1',
      'sentry.environment': 'production',
      'sentry.segment.id': 'd'.repeat(16),
      'sentry.trace_lifecycle': 'stream',
      'sentry.sdk.name': 'sentry.javascript.nextjs',
      'sentry.sdk.version': '11.0.0',
    };
    const scrubbed = scrubSentrySpan(
      span({
        name: 'Largest contentful paint',
        attributes: {
          ...common,
          'sentry.segment.name': '/login',
          'browser.web_vital.lcp.value': 1234.5,
          'browser.web_vital.lcp.element': 'main > form > input[name="email"]',
          'browser.web_vital.lcp.url': 'https://app.example.com/me.png?token=private',
          'user.ip_address': '203.0.113.7',
          'user.email': 'member@example.com',
          'user_agent.original': 'private agent',
          'sentry.transaction': PRIVATE_PATH,
          'url.path': PRIVATE_PATH,
        },
      }),
      { deviceClass: 'mobile' },
    );

    expect(scrubbed.name).toBe('LCP');
    expect(scrubbed.attributes).toEqual({
      ...common,
      'sentry.segment.name': 'login',
      'browser.web_vital.lcp.value': 1234.5,
      'dormduri.device_class': 'mobile',
    });
  });

  it.each([
    ['page load', { 'sentry.op': 'pageload', 'url.path': PRIVATE_PATH }, 'main_chat'],
    ['navigation', { 'sentry.op': 'navigation', 'url.path': '/password-reset' }, 'password_reset'],
    [
      'browser의 BFF 요청',
      {
        'sentry.op': 'http.client',
        'sentry.origin': 'auto.http.browser',
        'http.request.method': 'GET',
        'url.path': '/api/chat/threads/thread-42',
      },
      'GET bff',
    ],
    [
      'browser의 page data 요청',
      {
        'sentry.op': 'http.client',
        'sentry.origin': 'auto.http.browser',
        'http.request.method': 'GET',
        'url.path': '/login',
      },
      'GET page',
    ],
    [
      'server의 API 요청',
      {
        'sentry.op': 'http.client',
        'sentry.origin': 'auto.http.node_fetch',
        'http.request.method': 'POST',
        'url.path': '/auth/login',
      },
      'POST api',
    ],
    [
      'server 요청의 route template',
      {
        'sentry.op': 'http.server',
        'http.method': 'GET',
        'http.route': '/api/chat/threads/[id]/read-marker',
      },
      'GET /api/chat/threads/[id]/read-marker',
    ],
    [
      'server 요청의 template이 아닌 경로',
      {
        'sentry.op': 'http.server',
        'http.method': 'GET',
        'http.route': '/api/chat/threads/thread-42',
      },
      'GET',
    ],
    ['INP', { 'sentry.op': 'ui.interaction.click' }, 'INP'],
    ['모르는 op', { 'sentry.op': 'resource.script' }, 'other'],
  ])('%s span 이름은 bounded 이름이다', (_label, attributes, name) => {
    expect(scrubSentrySpan(span({ name: PRIVATE_PATH, attributes })).name).toBe(name);
  });

  it.each([
    ['middleware GET /main/chat/threads/[id]', 'middleware GET /main/chat/threads/[id]'],
    ['middleware GET', 'middleware GET'],
    [`middleware GET ${PRIVATE_PATH}?email=private`, 'middleware GET'],
    [`middleware ${PRIVATE_PATH}`, 'other'],
  ])('proxy 실행 이름 %s은 method와 route template만 남는다', (raw, expected) => {
    const scrubbed = scrubSentrySpan(
      span({
        name: raw,
        attributes: { 'sentry.op': 'middleware', 'http.method': 'GET', 'sentry.segment.name': raw },
      }),
    );
    expect(scrubbed.name).toBe(expected);
    expect(scrubbed.attributes['sentry.segment.name']).toBe(expected);
  });

  it.each([
    ['/password-reset', 'password_reset'],
    ['Pageload', 'other'],
    ['POST /api/auth/login', 'POST /api/auth/login'],
    ['GET /main/chat/threads/thread-42', 'GET'],
  ])('segment 이름 %s은 같은 이름 규칙을 거친다', (raw, expected) => {
    const scrubbed = scrubSentrySpan(span({ attributes: { 'sentry.segment.name': raw } }));
    expect(scrubbed.attributes['sentry.segment.name']).toBe(expected);
  });

  it('응답 code는 status class로만 남긴다', () => {
    const scrubbed = scrubSentrySpan(
      span({ attributes: { 'sentry.op': 'http.client', 'http.response.status_code': 429 } }),
    );
    expect(scrubbed.attributes).toEqual({
      'sentry.op': 'http.client',
      'dormduri.status_class': '4xx',
    });
  });

  it('가림이 안에서 실패해도 원래 span을 돌려주지 않는다', () => {
    const attributes = new Proxy(
      { 'url.path': PRIVATE_PATH },
      {
        get() {
          throw new Error('attribute read failed');
        },
      },
    );
    const scrubbed = scrubSentrySpan(span({ name: PRIVATE_PATH, attributes }));

    expect(scrubbed).toEqual({
      trace_id: 'b'.repeat(32),
      span_id: 'a'.repeat(16),
      parent_span_id: 'c'.repeat(16),
      start_timestamp: 1,
      end_timestamp: 2,
      is_segment: false,
      name: 'other',
      status: 'ok',
      attributes: {},
    });
  });
});
