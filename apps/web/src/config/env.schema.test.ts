import { describe, expect, it } from 'vitest';
import {
  parseWebServerEnv,
  WEB_BUILD_PUBLIC_ENV_KEYS,
  WEB_BUILD_SECRET_ENV_KEYS,
  WEB_ENV_KEYS,
  WEB_RUNTIME_SERVER_ENV_KEYS,
  WebEnvValidationError,
  webEnvDefaults,
} from './env.schema';

describe('web env schema', () => {
  it('browser-public build input과 server runtime을 분리하고 build secret은 두지 않는다', () => {
    expect(WEB_BUILD_PUBLIC_ENV_KEYS).toContain('NEXT_PUBLIC_APP_URL');
    expect(WEB_RUNTIME_SERVER_ENV_KEYS).toContain('WEB_APP_URL');
    expect(WEB_RUNTIME_SERVER_ENV_KEYS).toContain('API_URL');
    expect(WEB_RUNTIME_SERVER_ENV_KEYS).not.toContain('NEXT_PUBLIC_APP_URL');
    // source map 업로드 token·조직·project는 CD upload job의 environment secret이라 Web env 정의에 없다.
    expect(WEB_BUILD_SECRET_ENV_KEYS).toEqual([]);
    for (const key of ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT']) {
      expect(WEB_ENV_KEYS.map((entry) => entry.key)).not.toContain(key);
    }
  });

  it('Landing 방문 통계 token은 공개 build input이고 runtime·secret 입력이 아니다', () => {
    expect(WEB_BUILD_PUBLIC_ENV_KEYS).toContain('NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN');
    expect(WEB_RUNTIME_SERVER_ENV_KEYS).not.toContain('NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN');
    expect(WEB_BUILD_SECRET_ENV_KEYS).not.toContain('NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN');
  });

  it('dev/test에서는 local defaults를 허용한다', () => {
    expect(parseWebServerEnv({ NODE_ENV: 'test' }, 'test')).toEqual(webEnvDefaults);
  });

  it('production에서는 API_URL 누락을 거부한다', () => {
    expect(() =>
      parseWebServerEnv(
        {
          NODE_ENV: 'production',
          WEB_APP_URL: 'https://dormduri.example.com',
        },
        'production',
      ),
    ).toThrow(WebEnvValidationError);
  });

  it('production에서는 localhost upstream fallback을 거부한다', () => {
    expect(() =>
      parseWebServerEnv(
        {
          NODE_ENV: 'production',
          WEB_APP_URL: 'https://dormduri.example.com',
          API_URL: 'http://localhost:4000',
        },
        'production',
      ),
    ).toThrow(/localhost/);
  });

  it('production canonical app origin은 주입된 HTTPS URL만 허용한다', () => {
    expect(() =>
      parseWebServerEnv(
        {
          NODE_ENV: 'production',
          WEB_APP_URL: 'http://app.example.com',
          API_URL: 'https://api.example.com',
        },
        'production',
      ),
    ).toThrow(/https/);

    expect(
      parseWebServerEnv(
        {
          NODE_ENV: 'production',
          WEB_APP_URL: 'https://replaceable-host.example/app/',
          API_URL: 'https://api.example.com',
        },
        'production',
      ).appUrl,
    ).toBe('https://replaceable-host.example/app');
  });

  it('invalid absolute URL을 거부한다', () => {
    expect(() =>
      parseWebServerEnv(
        {
          API_URL: 'postgres://localhost:5432/app',
        },
        'development',
      ),
    ).toThrow(WebEnvValidationError);
  });

  it('same-origin public API base default와 trailing slash normalization을 유지한다', () => {
    expect(
      parseWebServerEnv(
        {
          API_URL: 'https://api.example.com/',
          WEB_APP_URL: 'https://app.example.com/',
          NEXT_PUBLIC_API_URL: '/api/',
        },
        'production',
      ),
    ).toEqual({
      appUrl: 'https://app.example.com',
      apiUpstreamUrl: 'https://api.example.com',
      publicApiBase: '/api',
      legalLastSuccessDirectory: '/var/lib/dormduri/legal',
      realtimeSocketOrigin: 'https://app.example.com',
      operationalTelemetry: {
        environment: 'production',
        release: 'development',
        bffStructuredLoggingEnabled: true,
        bffSuccessSampleRate: 0.25,
      },
      sentry: {
        enabled: false,
        runtimeErrorsEnabled: false,
        performanceEnabled: false,
        privacyApproved: false,
        releaseEvidenceApproved: false,
        localRecordingEnabled: false,
        tracesSampleRate: 0.1,
      },
    });
  });

  it('법적 문서 마지막 성공본 디렉터리는 절대 경로만 받는다', () => {
    const base = { API_URL: 'https://api.example.com', WEB_APP_URL: 'https://app.example.com' };

    expect(
      parseWebServerEnv({ ...base, DORMDURI_LEGAL_LAST_SUCCESS_DIR: '/tmp/legal' }, 'production')
        .legalLastSuccessDirectory,
    ).toBe('/tmp/legal');
    expect(() =>
      parseWebServerEnv({ ...base, DORMDURI_LEGAL_LAST_SUCCESS_DIR: 'legal' }, 'production'),
    ).toThrow(WebEnvValidationError);
  });

  it('realtime socket origin은 비면 앱 URL의 origin이고, 주면 origin 하나만 받는다', () => {
    const base = {
      API_URL: 'https://api.example.com',
      WEB_APP_URL: 'https://app.example.com/web/',
    };
    const originOf = (value: string | undefined, mode: 'production' | 'development') =>
      parseWebServerEnv({ ...base, DORMDURI_REALTIME_SOCKET_ORIGIN: value }, mode)
        .realtimeSocketOrigin;

    expect(originOf(undefined, 'production')).toBe('https://app.example.com');
    expect(originOf('  ', 'production')).toBe('https://app.example.com');
    expect(originOf('https://rt.example.com', 'production')).toBe('https://rt.example.com');
    expect(originOf('http://127.0.0.1:4000', 'development')).toBe('http://127.0.0.1:4000');
    for (const rejected of [
      'https://rt.example.com/socket.io/',
      'https://rt.example.com?room=1',
      'https://user:pass@rt.example.com',
      'wss://rt.example.com',
      'rt.example.com',
    ]) {
      expect(() => originOf(rejected, 'production'), rejected).toThrow(WebEnvValidationError);
    }
    expect(() => originOf('http://rt.example.com', 'production')).toThrow(/https/);
  });

  it('production Sentry는 privacy, release evidence, HTTPS DSN이 없으면 no-op이다', () => {
    const base = {
      NODE_ENV: 'production',
      WEB_APP_URL: 'https://app.example.com',
      API_URL: 'https://api.example.com',
      NEXT_PUBLIC_SENTRY_ENABLED: '1',
    };

    expect(parseWebServerEnv(base, 'production').sentry.enabled).toBe(false);
    expect(
      parseWebServerEnv({ ...base, NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED: '1' }, 'production').sentry
        .enabled,
    ).toBe(false);
    expect(
      parseWebServerEnv(
        {
          ...base,
          NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED: '1',
          NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
        },
        'production',
      ).sentry.enabled,
    ).toBe(false);
    expect(
      parseWebServerEnv(
        {
          ...base,
          NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED: '1',
          NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
          NEXT_PUBLIC_SENTRY_DSN: 'http://public@sentry.example.com/1',
        },
        'production',
      ).sentry.enabled,
    ).toBe(false);

    expect(
      parseWebServerEnv(
        {
          ...base,
          NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED: '1',
          NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
          NEXT_PUBLIC_SENTRY_DSN: 'https://public@sentry.example.com/1',
          NEXT_PUBLIC_WEB_RELEASE: 'sha-123',
        },
        'production',
      ).sentry,
    ).toMatchObject({
      enabled: true,
      runtimeErrorsEnabled: true,
      performanceEnabled: true,
      privacyApproved: true,
      releaseEvidenceApproved: true,
      dsn: 'https://public@sentry.example.com/1',
    });
  });

  it('Sentry sample 설정 오류는 제품 env parsing을 중단하지 않는다', () => {
    expect(
      parseWebServerEnv(
        { NODE_ENV: 'test', NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: 'invalid' },
        'test',
      ).sentry.tracesSampleRate,
    ).toBe(0.1);
  });
});
