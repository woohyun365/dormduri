import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSentrySettings } from '../../../src/platform/observability/sentry/sentry-settings.js';

const DSN = 'https://public@o1234.ingest.example.invalid/1';

describe('readSentrySettings', () => {
  let directory: string;
  const warn = vi.fn();

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'sentry-settings-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true });
  });

  it.each([{}, { SENTRY_DSN: ' ' }, { SECRET_SOURCE: 'mounted-files' }])(
    'DSN이 없으면(%o) 켜지 않고 경고도 남기지 않는다',
    async (env) => {
      const mounted = env.SECRET_SOURCE ? { SECRET_MOUNT_DIRECTORY: directory } : {};

      await expect(readSentrySettings({ ...env, ...mounted }, warn)).resolves.toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it('release와 environment를 env에서 읽고 없으면 development로 둔다', async () => {
    await expect(readSentrySettings({ SENTRY_DSN: DSN })).resolves.toEqual({
      dsn: DSN,
      environment: 'development',
      release: 'development',
    });
    await expect(
      readSentrySettings({ SENTRY_DSN: DSN, NODE_ENV: 'production', SENTRY_RELEASE: 'sha-1' }),
    ).resolves.toEqual({ dsn: DSN, environment: 'production', release: 'sha-1' });
  });

  it('secret을 파일로 받으면 env가 아니라 그 파일의 DSN을 읽는다', async () => {
    writeFileSync(join(directory, 'SENTRY_DSN'), `${DSN}\n`);

    await expect(
      readSentrySettings({
        SECRET_SOURCE: 'mounted-files',
        SECRET_MOUNT_DIRECTORY: directory,
        SENTRY_DSN: 'https://env@example.invalid/2',
      }),
    ).resolves.toMatchObject({ dsn: DSN });
  });

  it('파일을 안전하게 읽을 수 없으면 켜지 않고 이유만 알린다', async () => {
    writeFileSync(join(directory, 'elsewhere'), DSN);
    symlinkSync(join(directory, 'elsewhere'), join(directory, 'SENTRY_DSN'));
    const env = { SECRET_SOURCE: 'mounted-files', SECRET_MOUNT_DIRECTORY: directory };

    await expect(readSentrySettings(env, warn)).resolves.toBeUndefined();
    await expect(
      readSentrySettings({ ...env, SECRET_MOUNT_DIRECTORY: 'relative' }, warn),
    ).resolves.toBeUndefined();
    expect(warn.mock.calls).toEqual([['UNSAFE_FILE'], ['INVALID_SOURCE']]);
  });
});
