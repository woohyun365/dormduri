import { renderAuthMailCard } from './auth-mail-card.js';
import {
  buildAuthMailContent,
  renderAuthMailText,
  type AuthMailInput,
} from './auth-mail-content.js';
import { AUTH_MAIL_THEME } from './auth-mail-theme.js';

export type RenderedAuthMail = {
  subject: string;
  html: string;
  text: string;
};

// One mail as the provider sends it: the subject, the code card HTML and the text part with the
// same words.
export function renderAuthMail(input: AuthMailInput): RenderedAuthMail {
  const content = buildAuthMailContent(input);
  return {
    subject: content.subject,
    html: renderAuthMailCard(content, AUTH_MAIL_THEME),
    text: renderAuthMailText(content),
  };
}
