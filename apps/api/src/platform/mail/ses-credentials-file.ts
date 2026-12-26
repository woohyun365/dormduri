import { readFile } from 'node:fs/promises';

// The API container gets no AWS credential from its environment. On the user host a timer assumes the SES sending
// role with the host role and writes a short-lived credential here in the credential_process JSON shape
// (infra/user-host/api/ses-credentials/ses-credentials-refresh.sh). The SDK calls this provider again when the returned
// expiration comes near, so each call reads the file anew and picks up the refreshed credential.
export type SesCredentialsFileFailure = 'missing' | 'unreadable' | 'malformed' | 'expired';

export class SesCredentialsFileError extends Error {
  readonly reason: SesCredentialsFileFailure;

  constructor(reason: SesCredentialsFileFailure) {
    super(`SES credential file is ${reason}.`);
    this.name = 'SesCredentialsFileError';
    this.reason = reason;
  }
}

export interface SesFileCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken: string;
  readonly expiration: Date;
}

export interface SesCredentialsFileOptions {
  readonly now?: () => Date;
  readonly read?: (path: string) => Promise<string>;
}

export function sesCredentialsFromFile(
  path: string,
  options: SesCredentialsFileOptions = {},
): () => Promise<SesFileCredentials> {
  const now = options.now ?? (() => new Date());
  const read = options.read ?? ((filePath: string) => readFile(filePath, 'utf8'));

  return async () => {
    let raw: string;
    try {
      raw = await read(path);
    } catch (error) {
      throw new SesCredentialsFileError(
        readErrorCode(error) === 'ENOENT' ? 'missing' : 'unreadable',
      );
    }

    const credentials = parseCredentials(raw);
    if (credentials.expiration.getTime() <= now().getTime()) {
      throw new SesCredentialsFileError('expired');
    }
    return credentials;
  };
}

function parseCredentials(raw: string): SesFileCredentials {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new SesCredentialsFileError('malformed');
  }
  if (typeof value !== 'object' || value === null) {
    throw new SesCredentialsFileError('malformed');
  }
  const record = value as Record<string, unknown>;
  const accessKeyId = nonEmptyString(record.AccessKeyId);
  const secretAccessKey = nonEmptyString(record.SecretAccessKey);
  const sessionToken = nonEmptyString(record.SessionToken);
  const expiration =
    typeof record.Expiration === 'string' ? new Date(record.Expiration) : new Date(Number.NaN);
  if (
    record.Version !== 1 ||
    !accessKeyId ||
    !secretAccessKey ||
    !sessionToken ||
    Number.isNaN(expiration.getTime())
  ) {
    throw new SesCredentialsFileError('malformed');
  }
  return { accessKeyId, secretAccessKey, sessionToken, expiration };
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function readErrorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error
    ? (error as { code?: unknown }).code
    : undefined;
}
