import { describe, expect, it } from 'vitest';
import { scrubSentryBreadcrumb, scrubSentryErrorEvent } from '../privacy';
import { scrubSentrySpan } from '../span-privacy';

describe('Sentry privacy scrub', () => {
  it('identity, request, form content를 제거하고 stack 위치만 유지한다', () => {
    const event = scrubSentryErrorEvent(
      {
        type: undefined,
        user: { email: 'knuStudent@kangwon.ac.kr' },
        request: { headers: { authorization: 'Bearer secret' }, data: 'private form' },
        extra: { chat: 'private chat' },
        tags: { routeGroup: 'signup', nickname: '감자친구' },
        contexts: {
          trace: { trace_id: 'a'.repeat(32), span_id: 'b'.repeat(16) },
          browser: { name: 'private-browser', version: 'private-version' },
        },
        exception: {
          values: [
            {
              type: 'TypeError',
              value: 'knuStudent@kangwon.ac.kr private value',
              stacktrace: {
                frames: [
                  {
                    filename: 'app.js?email=private',
                    abs_path: 'https://app.example.com/app.js?token=private',
                    function: 'render',
                    lineno: 10,
                    colno: 2,
                    context_line: 'const password = "secret"',
                    vars: { password: 'secret' },
                  },
                ],
              },
            },
          ],
        },
      },
      { originalException: new TypeError('private value') },
    );

    const serialized = JSON.stringify(event);
    expect(serialized).not.toMatch(/kangwon|Bearer|private form|private chat|감자친구|password/);
    expect(event.tags).toEqual({ routeGroup: 'signup' });
    expect(event.exception?.values?.[0]?.value).toBe('TypeError');
    expect(event.exception?.values?.[0]?.stacktrace?.frames?.[0]).toMatchObject({
      filename: 'app.js',
      abs_path: 'https://app.example.com/app.js',
      lineno: 10,
      colno: 2,
    });
    expect(event.contexts).not.toHaveProperty('browser');
  });

  it.each([
    '/api/auth/recovery-email',
    '/api/auth/recovery-email/code',
    '/api/auth/find-email/code',
    '/api/auth/find-email/verify',
  ])('%s 요청이 실패한 사건에 주소와 인증 코드를 남기지 않는다', (path) => {
    const typed = {
      email: 'roommate@example.com',
      code: '735190',
      loginEmail: 'member@kangwon.ac.kr',
    };
    const words = JSON.stringify(typed);
    const event = scrubSentryErrorEvent(
      {
        type: undefined,
        message: words,
        transaction: `POST ${path}?${words}`,
        request: { url: `https://app.example.com${path}`, data: words },
        extra: typed,
        breadcrumbs: [{ category: 'fetch', data: { url: path, body: words } }],
        exception: { values: [{ type: 'TypeError', value: words }] },
      },
      { originalException: new TypeError(words) },
    );

    expect(event.exception?.values?.[0]?.type).toBe('TypeError');
    expect(JSON.stringify(event)).not.toMatch(/roommate|735190|kangwon/);
  });

  it('console과 http breadcrumb는 수집하지 않는다', () => {
    expect(scrubSentryBreadcrumb({ category: 'console', message: 'private' })).toBeNull();
    expect(scrubSentryBreadcrumb({ type: 'http', data: { url: '/private' } })).toBeNull();
    expect(scrubSentryBreadcrumb({ category: 'ui.click', message: 'private label' })).toEqual({
      category: 'ui.click',
      level: undefined,
      timestamp: undefined,
      type: undefined,
    });
  });

  it('span에서 raw path와 허용하지 않은 attribute를 제거한다', () => {
    const span = scrubSentrySpan({
      span_id: 'a'.repeat(16),
      trace_id: 'b'.repeat(32),
      start_timestamp: 1,
      name: '/signup?email=private',
      is_segment: true,
      status: 'ok',
      attributes: {
        'sentry.op': 'pageload',
        'url.path': '/signup',
        'url.full': 'https://app.example.com/signup?email=private',
        email: 'private',
      },
    });

    expect(span.name).toBe('signup');
    expect(span.attributes).toEqual({ 'sentry.op': 'pageload' });
  });
});
