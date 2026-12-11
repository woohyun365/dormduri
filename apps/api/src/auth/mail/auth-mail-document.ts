// The HTML document around the mail body. Table layout and inline styles for mail apps; light only,
// declared with color-scheme so apps that honor it keep the light colors in dark mode. One style block
// holds the narrow rules and keep-all line breaking; the same values are inline where a stripped
// block matters.
import { escapeHtml, px, type AuthMailTheme } from './auth-mail-theme.js';

export function renderAuthMailDocument(input: {
  subject: string;
  preheader: string;
  theme: AuthMailTheme;
  /** Extra rules for narrow mail apps (max-width 480px). */
  narrowRules: string;
  body: string;
}): string {
  const { theme } = input;
  const pageColor = theme.light.layerBasement;
  return [
    '<!DOCTYPE html>',
    '<html lang="ko">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    '<meta name="supported-color-schemes" content="light">',
    `<title>${escapeHtml(input.subject)}</title>`,
    '<style>',
    `:root{color-scheme:light;}`,
    `body{margin:0;padding:0;-webkit-text-size-adjust:100%;word-break:keep-all;}`,
    `@media only screen and (max-width:480px){${input.narrowRules}}`,
    '</style>',
    '</head>',
    `<body style="margin:0;padding:0;background-color:${pageColor};">`,
    `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(input.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${pageColor};font-family:${theme.fontFamily.replaceAll('"', "'")};word-break:keep-all;">`,
    '<tr><td align="center" class="am-outer" style="padding:' +
      `${px(theme.space * 8)} ${px(theme.space * 4)};">`,
    input.body,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n');
}
