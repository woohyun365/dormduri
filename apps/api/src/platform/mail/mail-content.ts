// The blocks of a mail this service sends, shared by the card HTML and the text part. Each owner writes its own words
// (user/auth/mail, engagement/notifications/mail).

export type MailCode = { label: string; value: string; expiry: string };

export type MailAction = { label: string; url: string };

export type MailSummary = { lead: string | null; heading: string | null; items: string[] };

export type MailContent = {
  subject: string;
  /** Inbox preview line. It never carries the code. */
  preheader: string;
  title: string;
  lead: string[];
  code: MailCode | null;
  summary: MailSummary | null;
  action: MailAction | null;
  safety: string[];
  footer: string[];
};

export const MAIL_SERVICE_NAME = '돔두리';
export const MAIL_SITE_LABEL = 'dormduri.com';
/** The site a mail links to: a constant, not an env value, so development and test mails link there too. */
export const MAIL_SITE_ORIGIN = `https://${MAIL_SITE_LABEL}`;

// The text part sent with the HTML: the same blocks in order, the revision notice's link when it
// has one, and the footer.
export function renderMailText(content: MailContent): string {
  const blocks: string[][] = [content.lead];
  if (content.code)
    blocks.push([`${content.code.label}: ${content.code.value}`, content.code.expiry]);
  if (content.summary) {
    const summary: string[] = [];
    if (content.summary.lead) summary.push(content.summary.lead);
    if (content.summary.heading) summary.push(`${content.summary.heading}:`);
    summary.push(...content.summary.items.map((item) => `- ${item}`));
    blocks.push(summary);
  }
  if (content.action) blocks.push([`${content.action.label}: ${content.action.url}`]);
  if (content.safety.length > 0) blocks.push(content.safety);
  blocks.push(['--', ...content.footer]);
  return blocks.map((block) => block.join('\n')).join('\n\n');
}
