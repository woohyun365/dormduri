// 보고 표를 적는 글자 모양(report.mjs, realtime-report.mjs).
export const table = (heads, rows) =>
  [heads, heads.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');
export const orUnknown = (value, show) => (value === null ? '모름' : show(value));
export const ms = (value) => `${Math.round(value)} ms`;
export const percent = (value) => orUnknown(value, (known) => `${(known * 100).toFixed(1)}%`);
export const countsText = (counts) =>
  Object.entries(counts)
    .map(([name, count]) => `${name} ${count}`)
    .join(', ');
