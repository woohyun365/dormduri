// The M1 "코드 카드" mail: the service name above a card, a title, the code in its own weak brand box
// with the expiry, then the safety line under a rule. The revision notice puts the change summary in
// the same box and a full brand link button after it. The reader finds the code first.
import type { AuthMailContent } from './auth-mail-content.js';
import { AUTH_MAIL_SERVICE_NAME } from './auth-mail-content.js';
import { renderAuthMailDocument } from './auth-mail-document.js';
import { escapeHtml, px, typeStyle, type AuthMailTheme } from './auth-mail-theme.js';

const CONTENT_WIDTH = 140; // × space = 560px column

function paragraph(text: string, style: string): string {
  return `<p style="margin:0;${style}">${escapeHtml(text)}</p>`;
}

export function renderAuthMailCard(content: AuthMailContent, theme: AuthMailTheme): string {
  const { light, type, space } = theme;
  const gap = (n: number) =>
    `<div style="height:${px(space * n)};line-height:${px(space * n)};">&nbsp;</div>`;
  const box = (inner: string, align: 'center' | 'left') =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td align="${align}" style="background-color:${light.brandWeak};border-radius:${px(theme.radius.control)};padding:${px(space * 5)}${align === 'center' ? ` ${px(space * 4)}` : ''};">${inner}</td>` +
    `</tr></table>`;
  const parts: string[] = [];

  parts.push(paragraph(content.title, `${typeStyle(type.title)}color:${light.fgNeutral};`));
  for (const line of content.lead) {
    parts.push(gap(3));
    parts.push(paragraph(line, `${typeStyle(type.body)}color:${light.fgMuted};`));
  }

  if (content.code) {
    parts.push(gap(6));
    parts.push(
      box(
        paragraph(content.code.label, `${typeStyle(type.label)}color:${light.fgMuted};`) +
          `<p style="margin:${px(space)} 0 0;${typeStyle(type.display)}letter-spacing:${px(space * 2)};font-variant-numeric:tabular-nums;color:${light.fgNeutral};">${escapeHtml(content.code.value)}</p>` +
          paragraph(
            content.code.expiry,
            `margin-top:${px(space)};${typeStyle(type.bodySmall)}color:${light.fgMuted};`,
          ),
        'center',
      ),
    );
  }

  if (content.summary) {
    const { summary } = content;
    parts.push(gap(6));
    let block = '';
    if (summary.lead) {
      block += paragraph(summary.lead, `${typeStyle(type.body)}color:${light.fgNeutral};`);
    }
    if (summary.heading) {
      block += paragraph(
        summary.heading,
        `${summary.lead ? `margin-top:${px(space * 3)};` : ''}${typeStyle(type.label)}font-weight:700;color:${light.fgNeutral};`,
      );
    }
    if (summary.items.length > 0) {
      block +=
        `<ul style="margin:${px(space * 2)} 0 0;padding:0 0 0 ${px(space * 5)};${typeStyle(type.bodySmall)}color:${light.fgNeutral};">` +
        summary.items
          .map((item) => `<li style="margin:0 0 ${px(space)};">${escapeHtml(item)}</li>`)
          .join('') +
        '</ul>';
    }
    parts.push(box(block, 'left'));
  }

  if (content.action) {
    parts.push(gap(6));
    parts.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td align="center" style="background-color:${light.brandSolid};border-radius:${px(theme.radius.control)};">` +
        `<a href="${escapeHtml(content.action.url)}" target="_blank" style="display:block;padding:${px((theme.targetPrimary - type.body.lineHeight) / 2 + space)} ${px(space * 6)};${typeStyle(type.body)}font-weight:700;color:${light.fgOnBrand};text-decoration:none;border-radius:${px(theme.radius.control)};">${escapeHtml(content.action.label)}</a>` +
        `</td></tr></table>`,
    );
  }

  if (content.safety.length > 0) {
    parts.push(gap(6));
    parts.push(
      `<div style="border-top:1px solid ${light.strokeSubtle};padding-top:${px(space * 5)};">` +
        content.safety
          .map((line) => paragraph(line, `${typeStyle(type.bodySmall)}color:${light.fgMuted};`))
          .join('') +
        '</div>',
    );
  }

  const body =
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${px(space * CONTENT_WIDTH)};">` +
    `<tr><td style="padding:0 ${px(space)} ${px(space * 4)};">` +
    paragraph(
      AUTH_MAIL_SERVICE_NAME,
      `${typeStyle(type.titleSmall)}font-weight:700;color:${light.fgBrand};`,
    ) +
    '</td></tr>' +
    `<tr><td class="am-card" style="background-color:${light.layerDefault};border:1px solid ${light.strokeSubtle};border-radius:${px(theme.radius.panel)};padding:${px(space * 8)};">` +
    parts.join('') +
    '</td></tr>' +
    `<tr><td style="padding:${px(space * 5)} ${px(space)} 0;">` +
    content.footer
      .map((line) => paragraph(line, `${typeStyle(type.label)}color:${light.fgMuted};`))
      .join('') +
    '</td></tr></table>';

  return renderAuthMailDocument({
    subject: content.subject,
    preheader: content.preheader,
    theme,
    narrowRules: `.am-card{padding:${px(space * 6)} ${px(space * 5)} !important;}.am-outer{padding:${px(space * 5)} ${px(space * 3)} !important;}`,
    body,
  });
}
