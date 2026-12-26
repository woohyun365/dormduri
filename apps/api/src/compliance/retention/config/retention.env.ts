import Joi, { type CustomHelpers } from 'joi';
import { defineEnvKeys } from '#platform/config/environment/env-key.definition.js';
import {
  isForbiddenProductionValue,
  productionRequiredString,
  type EnvSchemaDefinition,
} from '#platform/config/environment/joi-helpers.js';
import {
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
  DEFAULT_RETENTION_KEY_VERSION,
  LEGACY_RETENTION_KEY_VERSION,
  RETENTION_ENV_KEY_VERSION_PATTERN,
} from './retention-key-names.js';

const X25519_PUBLIC_KEY_BYTES = 32;

// Production names every key version: the local defaults and the old symmetric version name are rejected there.
function retentionKeyVersion(defaultVersion: string, options: { legacyForbidden: boolean }) {
  const base = Joi.string().trim().pattern(RETENTION_ENV_KEY_VERSION_PATTERN);
  const schema = options.legacyForbidden ? base.invalid(LEGACY_RETENTION_KEY_VERSION) : base;
  return schema.when('NODE_ENV', {
    is: 'production',
    then: Joi.required().custom(rejectProductionDefault, 'production key version guard'),
    otherwise: Joi.optional().default(defaultVersion),
  });
}

function retentionPublicKey() {
  return productionRequiredString({ base64: true, forbidProductionPlaceholder: true }).custom(
    keyBytes({ exact: X25519_PUBLIC_KEY_BYTES }),
    'retention public key length',
  );
}

function rejectProductionDefault(value: string, helpers: CustomHelpers): string {
  return isForbiddenProductionValue(value) ? (helpers.error('any.invalid') as never) : value;
}

const LOCAL_IDENTITY_HMAC_KEY_BYTES = Buffer.from(
  DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
  'base64',
);

// The local identity HMAC key is in the repository. Its base64 text carries no `local-` mark for the placeholder guard,
// so production rejects its bytes here, whatever base64 spelling carries them.
function rejectProductionLocalHmacKey(value: string, helpers: CustomHelpers): string {
  const ancestors = helpers.state.ancestors as unknown[];
  const env = ancestors[0] as { NODE_ENV?: unknown } | undefined;
  const isLocalKey = Buffer.from(value.trim(), 'base64').equals(LOCAL_IDENTITY_HMAC_KEY_BYTES);
  return env?.NODE_ENV === 'production' && isLocalKey
    ? (helpers.error('any.invalid') as never)
    : value;
}

function keyBytes(length: { exact?: number; min?: number }) {
  return (value: string, helpers: CustomHelpers): string => {
    const bytes = Buffer.from(value.trim(), 'base64').length;
    const valid =
      (length.exact === undefined || bytes === length.exact) &&
      (length.min === undefined || bytes >= length.min);
    return valid ? value : (helpers.error('any.invalid') as never);
  };
}

export const retentionEnvSchema = {
  RETENTION_IDENTITY_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_IDENTITY_KEY_VERSION: retentionKeyVersion(DEFAULT_RETENTION_KEY_VERSION, {
    legacyForbidden: true,
  }),
  RETENTION_IDENTITY_HMAC_KEY_BASE64: productionRequiredString({
    nonProductionDefault: DEFAULT_RETENTION_IDENTITY_HMAC_KEY_BASE64,
    base64: true,
    forbidProductionPlaceholder: true,
  })
    .custom(keyBytes({ min: 32 }), 'retention identity HMAC key length')
    .custom(rejectProductionLocalHmacKey, 'retention identity HMAC local key guard'),
  RETENTION_IDENTITY_HMAC_KEY_VERSION: retentionKeyVersion(
    DEFAULT_RETENTION_IDENTITY_HMAC_KEY_VERSION,
    {
      legacyForbidden: false,
    },
  ),
  RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_CHAT_BODY_KEY_VERSION: retentionKeyVersion(DEFAULT_RETENTION_KEY_VERSION, {
    legacyForbidden: true,
  }),
  RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_NICKNAME_AUDIT_KEY_VERSION: retentionKeyVersion(DEFAULT_RETENTION_KEY_VERSION, {
    legacyForbidden: true,
  }),
  RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_KEY_VERSION: retentionKeyVersion(
    DEFAULT_RETENTION_KEY_VERSION,
    { legacyForbidden: true },
  ),
  RETENTION_VAULT_SEASON_PROFILE_HISTORY_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_SEASON_PROFILE_HISTORY_KEY_VERSION: retentionKeyVersion(
    DEFAULT_RETENTION_KEY_VERSION,
    { legacyForbidden: true },
  ),
  RETENTION_VAULT_MATCH_HISTORY_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION: retentionKeyVersion(DEFAULT_RETENTION_KEY_VERSION, {
    legacyForbidden: true,
  }),
  RETENTION_VAULT_AUTH_SECURITY_RECORD_PUBLIC_KEY_BASE64: retentionPublicKey(),
  RETENTION_VAULT_AUTH_SECURITY_RECORD_KEY_VERSION: retentionKeyVersion(
    DEFAULT_RETENTION_KEY_VERSION,
    { legacyForbidden: true },
  ),
} satisfies EnvSchemaDefinition;

export const retentionEnvKeys = defineEnvKeys([
  {
    key: 'RETENTION_IDENTITY_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals retained identity anchors; the private key stays in the backoffice bundle.',
  },
  {
    key: 'RETENTION_IDENTITY_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the retained identity public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_IDENTITY_HMAC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 HMAC key (32 bytes or more) of retained identity email hashes, actor keys and vault payload digests.',
  },
  {
    key: 'RETENTION_IDENTITY_HMAC_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version name of the retained identity HMAC key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description: 'Base64 raw X25519 public key that seals the chat body retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_CHAT_BODY_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the chat body retention vault public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_NICKNAME_AUDIT_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals the nickname audit archive retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_NICKNAME_AUDIT_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the nickname audit archive retention vault public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals the academic identity audit archive retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_ACADEMIC_IDENTITY_AUDIT_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the academic identity audit archive retention vault public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_SEASON_PROFILE_HISTORY_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals the season profile history archive retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_SEASON_PROFILE_HISTORY_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the season profile history archive retention vault public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_MATCH_HISTORY_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals the match history archive retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_MATCH_HISTORY_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the match history archive retention vault public key, kept in the runtime bundle with it.',
  },
  {
    key: 'RETENTION_VAULT_AUTH_SECURITY_RECORD_PUBLIC_KEY_BASE64',
    owner: 'retention',
    category: 'secret',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Base64 raw X25519 public key that seals the withdrawn member session and security event retention vault objects.',
  },
  {
    key: 'RETENTION_VAULT_AUTH_SECURITY_RECORD_KEY_VERSION',
    owner: 'retention',
    category: 'retention',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Key version of the withdrawn member session and security event retention vault public key, kept in the runtime bundle with it.',
  },
] as const);
