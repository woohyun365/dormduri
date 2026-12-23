import type { ConfigType } from '@nestjs/config';
import type emailConfig from './email.config.js';

export class EmailSenderProviderConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailSenderProviderConfigError';
  }
}

/** The sender of the configured provider. The stub writes mails to the log, so production refuses it. */
export function selectMailProvider<Sender>(
  settings: Pick<ConfigType<typeof emailConfig>, 'provider'>,
  delegates: { stub: Sender; ses: Sender },
  nodeEnv = process.env.NODE_ENV,
): Sender {
  switch (settings.provider) {
    case 'stub':
      if (nodeEnv === 'production') {
        throw new EmailSenderProviderConfigError('Stub email sender is not allowed in production.');
      }
      return delegates.stub;
    case 'ses':
      return delegates.ses;
    default:
      throw new EmailSenderProviderConfigError('Unsupported email provider.');
  }
}
