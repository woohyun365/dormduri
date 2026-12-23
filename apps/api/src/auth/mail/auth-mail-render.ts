import { renderMailCard } from '../../platform/mail/mail-card.js';
import { renderMailText } from '../../platform/mail/mail-content.js';
import { MAIL_THEME } from '../../platform/mail/mail-theme.js';
import type { RenderedMail } from '../../platform/mail/ses-mail-transport.js';
import { buildAuthMailContent, type AuthMailInput } from './auth-mail-content.js';

// One mail as the provider sends it: the subject, the code card HTML and the text part with the
// same words.
export function renderAuthMail(input: AuthMailInput): RenderedMail {
  const content = buildAuthMailContent(input);
  return {
    subject: content.subject,
    html: renderMailCard(content, MAIL_THEME),
    text: renderMailText(content),
  };
}
