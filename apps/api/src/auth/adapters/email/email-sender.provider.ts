import type { ConfigType } from '@nestjs/config';
import type emailConfig from '../../../platform/mail/email.config.js';
import { selectMailProvider } from '../../../platform/mail/mail-provider.js';
import type { EmailSender } from './email-sender.interface.js';

export { EmailSenderProviderConfigError } from '../../../platform/mail/mail-provider.js';

export function selectEmailSenderDelegate(
  settings: Pick<ConfigType<typeof emailConfig>, 'provider'>,
  delegates: { stub: EmailSender; ses: EmailSender },
  nodeEnv = process.env.NODE_ENV,
): EmailSender {
  return selectMailProvider(settings, delegates, nodeEnv);
}
