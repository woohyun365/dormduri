import { MountedFileSecretReader } from '../../../config/secrets/readers/mounted-file-secret-reader.js';
import { SecretReadError } from '../../../config/secrets/secret-reader.port.js';

export interface SentrySettings {
  readonly dsn: string;
  readonly environment: string;
  readonly release: string;
}

/**
 * Reads the settings before the API prepares its environment, because Sentry instruments only the modules that load
 * after it starts. So neither this file nor `start-sentry.ts` may import a module that loads Nest, such as a
 * `*.config.ts` file.
 *
 * Returns `undefined`, so the API starts without Sentry, when there is no DSN or it cannot be read safely.
 */
export async function readSentrySettings(
  env: NodeJS.ProcessEnv,
  warn: (reason: string) => void = () => undefined,
): Promise<SentrySettings | undefined> {
  const dsn = await readDsn(env).catch((error: unknown) => {
    const reason = error instanceof SecretReadError ? error.code : 'INVALID_SOURCE';
    if (reason !== 'MISSING') warn(reason);
    return undefined;
  });
  if (!dsn) return undefined;
  return {
    dsn,
    environment: env.NODE_ENV?.trim() || 'development',
    release: env.SENTRY_RELEASE?.trim() || 'development',
  };
}

async function readDsn(env: NodeJS.ProcessEnv): Promise<string | undefined> {
  if (env.SECRET_SOURCE?.trim().toLowerCase() !== 'mounted-files') return env.SENTRY_DSN?.trim();
  const directory = env.SECRET_MOUNT_DIRECTORY?.trim() ?? '';
  return new MountedFileSecretReader(directory).readSecret('SENTRY_DSN');
}
