import { describe, expect, it } from 'vitest';
import { resolveSentryBuildConfig } from '../build-config';

const openGate = {
  SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '1',
  SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
  SENTRY_RELEASE: 'sha-1',
  NEXT_PUBLIC_WEB_RELEASE: 'sha-1',
};

describe('Sentry build config', () => {
  it('업로드·evidence 승인 flag가 하나라도 없으면 source map과 debug ID를 만들지 않는다', () => {
    for (const env of [
      { ...openGate, SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '0' },
      { ...openGate, SENTRY_RELEASE_EVIDENCE_APPROVED: '0' },
      { NEXT_PUBLIC_WEB_RELEASE: 'sha-1' },
    ]) {
      const config = resolveSentryBuildConfig(env);

      expect(config.sourceMapsEnabled).toBe(false);
      expect(config.options.sourcemaps).toEqual({ upload: false, injectDebugIds: false });
    }
  });

  it('gate가 열리면 token·조직·project 없이 debug ID를 넣은 source map을 남기고 build 안에서 올리지 않는다', () => {
    const config = resolveSentryBuildConfig(openGate);

    expect(config.sourceMapsRequested).toBe(true);
    expect(config.sourceMapsEnabled).toBe(true);
    expect(config.options.sourcemaps).toEqual({ upload: false, delete: false });
    expect(config.options.release).toEqual({ name: 'sha-1', create: false, finalize: false });
    expect(config.options.authToken).toBeUndefined();
    expect(config.options.org).toBeUndefined();
    expect(config.options.project).toBeUndefined();
  });

  it('build env에 업로드 token·조직·project가 있어도 build 설정에 넣지 않는다', () => {
    const config = resolveSentryBuildConfig({
      ...openGate,
      SENTRY_ORG: 'org',
      SENTRY_PROJECT: 'web',
      SENTRY_AUTH_TOKEN: 'secret-token',
    });

    expect(config.options.authToken).toBeUndefined();
    expect(config.options.org).toBeUndefined();
    expect(config.options.project).toBeUndefined();
    expect(JSON.stringify(config.options)).not.toContain('secret-token');
  });

  it('client/server release가 다르거나 기본값이면 source map을 만들지 않는다', () => {
    for (const env of [
      { ...openGate, SENTRY_RELEASE: 'server-sha', NEXT_PUBLIC_WEB_RELEASE: 'client-sha' },
      { ...openGate, SENTRY_RELEASE: undefined },
      { ...openGate, SENTRY_RELEASE: 'development', NEXT_PUBLIC_WEB_RELEASE: 'development' },
    ]) {
      expect(resolveSentryBuildConfig(env).sourceMapsEnabled).toBe(false);
    }
  });

  it('browser event를 Web origin으로 우회시키는 tunnel route를 두지 않는다', () => {
    expect(resolveSentryBuildConfig(openGate).options.tunnelRoute).toBeUndefined();
  });
});
