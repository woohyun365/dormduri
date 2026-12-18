import Joi from 'joi';
import { defineEnvKeys } from '../../../config/environment/env-key.definition.js';
import { DEFAULT_EMAIL_PROVIDER } from './email.config.js';
import {
  emailWhenProviderIsSes,
  stringWhenProviderIsSes,
  type EnvSchemaDefinition,
} from '../../../config/environment/joi-helpers.js';

export const emailEnvSchema = {
  EMAIL_PROVIDER: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().valid('ses').required(),
    otherwise: Joi.string().valid('stub', 'ses').default(DEFAULT_EMAIL_PROVIDER),
  }),
  SES_REGION: stringWhenProviderIsSes(),
  SES_FROM_EMAIL: emailWhenProviderIsSes(),
  SES_FROM_NAME: Joi.string().trim().optional(),
  SES_REPLY_TO_EMAIL: emailWhenProviderIsSes(),
  SES_CONFIGURATION_SET: Joi.string().trim().optional(),
  SES_CREDENTIALS_FILE: Joi.string()
    .trim()
    .pattern(/^\/[^\s]+$/u)
    .when('NODE_ENV', { is: 'production', then: Joi.required(), otherwise: Joi.optional() }),
} satisfies EnvSchemaDefinition;

export const emailEnvKeys = defineEnvKeys([
  {
    key: 'EMAIL_PROVIDER',
    owner: 'auth-mail',
    category: 'email',
    source: 'process-env',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    description: 'Email provider selector. Production must use ses.',
  },
  {
    key: 'SES_REGION',
    owner: 'auth-mail',
    category: 'email',
    source: 'process-env',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    forbidProductionPlaceholder: true,
    description: 'AWS SES region used by the production email provider.',
  },
  {
    key: 'SES_FROM_EMAIL',
    owner: 'auth-mail',
    category: 'email',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description: 'Verified SES sender email address, kept in the runtime secret.',
  },
  {
    key: 'SES_FROM_NAME',
    owner: 'auth-mail',
    category: 'email',
    source: 'process-env',
    defaultPolicy: 'optional',
    description: 'Optional display name for SES sender.',
  },
  {
    key: 'SES_REPLY_TO_EMAIL',
    owner: 'auth-mail',
    category: 'email',
    source: 'secret-store',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    secret: true,
    forbidProductionPlaceholder: true,
    description:
      'Public inquiry mailbox used as the SES Reply-To address, kept in the runtime secret.',
  },
  {
    key: 'SES_CONFIGURATION_SET',
    owner: 'auth-mail',
    category: 'email',
    source: 'process-env',
    defaultPolicy: 'optional',
    description: 'Optional SES configuration set name.',
  },
  {
    key: 'SES_CREDENTIALS_FILE',
    owner: 'auth-mail',
    category: 'email',
    source: 'process-env',
    defaultPolicy: 'production-required',
    requiredInProduction: true,
    description:
      'Absolute path of the short-lived SES credential file (credential_process JSON) the user host refresher writes. Unset uses the default AWS provider chain (local smoke only).',
  },
] as const);
