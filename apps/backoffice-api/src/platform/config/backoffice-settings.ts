import {
  CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
  defaultCodeRequestBackstopLimit,
  LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  LOCAL_AUTH_PERSISTENCE_HMAC_SECRET,
  type CodeRequestLimit,
} from '@repo/account-data-access';
import {
  createRetentionIdentityHmacKey,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  parseRetentionOpenKeyrings,
  type RetentionIdentityHmacKey,
  type RetentionOpenKeyrings,
} from '@repo/retention-data-access';
import { z } from 'zod';

/**
 * Fixed origin of the backoffice (README §3): the operator opens
 * `http://localhost:4300` through an SSM port forward. The WebAuthn RP ID and the expected
 * origin are code constants, not env values, because changing them re-registers every passkey.
 */
export const BACKOFFICE_ORIGIN = 'http://localhost:4300';
export const BACKOFFICE_WEBAUTHN_RP_ID = 'localhost';
export const BACKOFFICE_WEBAUTHN_RP_NAME = 'dormduri backoffice';

export const BACKOFFICE_SETTINGS = Symbol('BACKOFFICE_SETTINGS');

const LOCAL_IDENTITY_HMAC_KEY = Buffer.from(LOCAL_RETENTION_IDENTITY_HMAC_KEY_BASE64, 'base64');

const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const databaseUrl = z
  .string()
  .min(1)
  .refine((value) => /^postgres(?:ql)?:\/\//u.test(value), 'must be a postgresql:// URL');

// 32 random bytes, base64 encoded (TOTP encryption key, README §6).
const encryptionKey = z
  .string()
  .min(1)
  .transform((value, context) => {
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32) {
      context.addIssue({ code: 'custom', message: 'must be 32 bytes encoded as base64' });
      return z.NEVER;
    }
    return key;
  });

// The private keys that open retained data, by purpose (data-retention.md DR-R24). The messages never repeat the value.
const retentionOpenKeys = z
  .string()
  .min(1)
  .transform((value, context) => {
    try {
      return parseRetentionOpenKeyrings(JSON.parse(value));
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'must be a JSON object with the open key list of every retention purpose',
      });
      return z.NEVER;
    }
  });

/** The secret and version under which the user API stores an address: production needs both, elsewhere the local ones. */
const LOOKUP_KEY_FIELDS = [
  'AUTH_PERSISTENCE_HMAC_SECRET',
  'AUTH_PERSISTENCE_HMAC_KEY_VERSION',
] as const;

/** The retained data disclosure settings: production needs all four, elsewhere all or none. */
const DISCLOSURE_FIELDS = [
  'BACKOFFICE_DISCLOSURE_DATABASE_URL',
  'RETENTION_OPEN_KEYS_JSON',
  'RETENTION_IDENTITY_HMAC_KEY_BASE64',
  'RETENTION_IDENTITY_HMAC_KEY_VERSION',
] as const;

const backofficeEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    BACKOFFICE_API_PORT: z.coerce.number().int().min(1).max(65_535).default(4310),
    BACKOFFICE_DATABASE_URL: databaseUrl,
    BACKOFFICE_RETENTION_DATABASE_URL: databaseUrl,
    BACKOFFICE_DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
    BACKOFFICE_RETENTION_DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(4).default(1),
    BACKOFFICE_DISCLOSURE_DATABASE_URL: databaseUrl.optional(),
    BACKOFFICE_TOTP_ENCRYPTION_KEY: encryptionKey,
    RETENTION_OPEN_KEYS_JSON: retentionOpenKeys.optional(),
    RETENTION_IDENTITY_HMAC_KEY_BASE64: z.string().min(1).optional(),
    RETENTION_IDENTITY_HMAC_KEY_VERSION: z.string().min(1).optional(),
    AUTH_PERSISTENCE_HMAC_SECRET: z.string().trim().min(1).optional(),
    AUTH_PERSISTENCE_HMAC_KEY_VERSION: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9._-]{0,31}$/u, 'must be 1-32 characters of a-z 0-9 . _ -')
      .optional(),
    // Set here only when the user host sets them, to the same values.
    CODE_REQUEST_BACKSTOP_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .default(CODE_REQUEST_BACKSTOP_WINDOW_SECONDS),
    CODE_REQUEST_BACKSTOP_LIMIT: z.coerce.number().int().min(1).optional(),
    BACKOFFICE_METRICS_BEARER_TOKEN: z.string().min(32).optional(),
    BACKOFFICE_RETENTION_JOB_ENABLED: booleanFlag.optional(),
    BACKOFFICE_RETENTION_JOB_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(60_000)
      .max(86_400_000)
      .default(3_600_000),
    BACKOFFICE_OPERATIONS_COLLECTOR_ENABLED: booleanFlag.optional(),
    BACKOFFICE_LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && !env.BACKOFFICE_METRICS_BEARER_TOKEN) {
      context.addIssue({
        code: 'custom',
        path: ['BACKOFFICE_METRICS_BEARER_TOKEN'],
        message: 'is required in production',
      });
    }
    if (env.NODE_ENV === 'production') {
      for (const field of LOOKUP_KEY_FIELDS) {
        if (env[field] === undefined) {
          context.addIssue({ code: 'custom', path: [field], message: 'is required in production' });
        }
      }
      // With the local secret of the repository every code mail lookup would find nothing without an error.
      if (env.AUTH_PERSISTENCE_HMAC_SECRET === LOCAL_AUTH_PERSISTENCE_HMAC_SECRET) {
        context.addIssue({
          code: 'custom',
          path: ['AUTH_PERSISTENCE_HMAC_SECRET'],
          message: 'must not be the local default in production',
        });
      }
    }
    if (env.BACKOFFICE_DATABASE_URL === env.BACKOFFICE_RETENTION_DATABASE_URL) {
      // The cleanup job must use its own LOGIN user (dormduri_backoffice_retention, README §1).
      context.addIssue({
        code: 'custom',
        path: ['BACKOFFICE_RETENTION_DATABASE_URL'],
        message: 'must differ from BACKOFFICE_DATABASE_URL',
      });
    }
    const missing = DISCLOSURE_FIELDS.filter((field) => env[field] === undefined);
    if (missing.length === DISCLOSURE_FIELDS.length && env.NODE_ENV !== 'production') {
      return;
    }
    for (const field of missing) {
      context.addIssue({
        code: 'custom',
        path: [field],
        message:
          env.NODE_ENV === 'production'
            ? 'is required in production'
            : 'is required with the other retained data disclosure settings',
      });
    }
    if (
      env.BACKOFFICE_DISCLOSURE_DATABASE_URL === env.BACKOFFICE_DATABASE_URL ||
      env.BACKOFFICE_DISCLOSURE_DATABASE_URL === env.BACKOFFICE_RETENTION_DATABASE_URL
    ) {
      // Only dormduri_backoffice_disclosure reads retained data (infra/database/README.md grant 표).
      context.addIssue({
        code: 'custom',
        path: ['BACKOFFICE_DISCLOSURE_DATABASE_URL'],
        message: 'must differ from the two other database URLs',
      });
    }
    if (env.RETENTION_IDENTITY_HMAC_KEY_BASE64 && env.RETENTION_IDENTITY_HMAC_KEY_VERSION) {
      try {
        const { key, keyVersion } = createRetentionIdentityHmacKey({
          key: env.RETENTION_IDENTITY_HMAC_KEY_BASE64,
          keyVersion: env.RETENTION_IDENTITY_HMAC_KEY_VERSION,
        });
        // With the local key of the repository every email lookup would miss without an error. The bytes are compared,
        // whatever base64 spelling carries them.
        const local = {
          RETENTION_IDENTITY_HMAC_KEY_BASE64: key.equals(LOCAL_IDENTITY_HMAC_KEY),
          RETENTION_IDENTITY_HMAC_KEY_VERSION:
            keyVersion === LOCAL_RETENTION_IDENTITY_HMAC_KEY_VERSION,
        };
        for (const [field, isLocal] of Object.entries(local)) {
          if (env.NODE_ENV === 'production' && isLocal) {
            context.addIssue({
              code: 'custom',
              path: [field],
              message: 'must not be the local default in production',
            });
          }
        }
      } catch {
        context.addIssue({
          code: 'custom',
          path: ['RETENTION_IDENTITY_HMAC_KEY_BASE64'],
          message:
            'must be at least 32 bytes encoded as base64, with a version name of 1-64 characters of A-Z a-z 0-9 . _ -',
        });
      }
    }
  });

export interface BackofficeDisclosureSettings {
  readonly databaseUrl: string;
  readonly openKeyrings: RetentionOpenKeyrings;
  readonly identityHmacKey: RetentionIdentityHmacKey;
}

/** The HMAC key of the user API for stored addresses (`AUTH_PERSISTENCE_HMAC_*` there, the same values here). */
export interface AddressLookupKey {
  readonly secret: string;
  readonly keyVersion: string;
}

export interface BackofficeSettings {
  readonly env: 'development' | 'test' | 'production';
  readonly port: number;
  readonly database: {
    readonly runtimeUrl: string;
    readonly retentionUrl: string;
    readonly runtimePoolMax: number;
    readonly retentionPoolMax: number;
  };
  /**
   * Retained data disclosure (OA-R11): its own LOGIN user and the keys that open and look up retained data. `null` only
   * outside production, and then no disclosure client exists.
   */
  readonly disclosure: BackofficeDisclosureSettings | null;
  readonly totpEncryptionKey: Buffer;
  /** Finds the code requests of an address (OA-R12) and says how close it is to the user API's limit. */
  readonly codeMail: {
    readonly lookupKey: AddressLookupKey;
    readonly requestLimit: CodeRequestLimit;
  };
  readonly metricsBearerToken: string | null;
  readonly retentionJob: { readonly enabled: boolean; readonly intervalMs: number };
  /** Operations queue collector and admin table statistics (D-BOF6, DA-14). */
  readonly operationsCollector: { readonly enabled: boolean };
  readonly logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export class BackofficeSettingsError extends Error {
  constructor(readonly fields: readonly string[]) {
    super(`backoffice settings rejected: ${fields.join(', ')}`);
    this.name = 'BackofficeSettingsError';
  }
}

function disclosureSettings(
  value: z.output<typeof backofficeEnvSchema>,
): BackofficeDisclosureSettings | null {
  if (
    value.BACKOFFICE_DISCLOSURE_DATABASE_URL === undefined ||
    value.RETENTION_OPEN_KEYS_JSON === undefined ||
    value.RETENTION_IDENTITY_HMAC_KEY_BASE64 === undefined ||
    value.RETENTION_IDENTITY_HMAC_KEY_VERSION === undefined
  ) {
    return null;
  }
  return {
    databaseUrl: value.BACKOFFICE_DISCLOSURE_DATABASE_URL,
    openKeyrings: value.RETENTION_OPEN_KEYS_JSON,
    identityHmacKey: createRetentionIdentityHmacKey({
      key: value.RETENTION_IDENTITY_HMAC_KEY_BASE64,
      keyVersion: value.RETENTION_IDENTITY_HMAC_KEY_VERSION,
    }),
  };
}

/** Parses the process env. The error names the fields only, never their values. */
export function loadBackofficeSettings(env: NodeJS.ProcessEnv): BackofficeSettings {
  const parsed = backofficeEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new BackofficeSettingsError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`),
    );
  }
  const value = parsed.data;
  return {
    env: value.NODE_ENV,
    port: value.BACKOFFICE_API_PORT,
    database: {
      runtimeUrl: value.BACKOFFICE_DATABASE_URL,
      retentionUrl: value.BACKOFFICE_RETENTION_DATABASE_URL,
      runtimePoolMax: value.BACKOFFICE_DATABASE_POOL_MAX,
      retentionPoolMax: value.BACKOFFICE_RETENTION_DATABASE_POOL_MAX,
    },
    disclosure: disclosureSettings(value),
    totpEncryptionKey: value.BACKOFFICE_TOTP_ENCRYPTION_KEY,
    codeMail: {
      lookupKey: {
        secret: value.AUTH_PERSISTENCE_HMAC_SECRET ?? LOCAL_AUTH_PERSISTENCE_HMAC_SECRET,
        keyVersion:
          value.AUTH_PERSISTENCE_HMAC_KEY_VERSION ?? LOCAL_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
      },
      requestLimit: {
        windowSeconds: value.CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
        limit:
          value.CODE_REQUEST_BACKSTOP_LIMIT ??
          defaultCodeRequestBackstopLimit(value.NODE_ENV === 'production'),
      },
    },
    metricsBearerToken: value.BACKOFFICE_METRICS_BEARER_TOKEN ?? null,
    retentionJob: {
      enabled: value.BACKOFFICE_RETENTION_JOB_ENABLED ?? value.NODE_ENV === 'production',
      intervalMs: value.BACKOFFICE_RETENTION_JOB_INTERVAL_MS,
    },
    operationsCollector: {
      enabled: value.BACKOFFICE_OPERATIONS_COLLECTOR_ENABLED ?? value.NODE_ENV === 'production',
    },
    logLevel: value.BACKOFFICE_LOG_LEVEL,
  };
}
