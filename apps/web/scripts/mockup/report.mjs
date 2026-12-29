// The side-by-side page of compare.mjs.
import { relative, resolve, sep } from 'node:path';

import { unexplained } from './diff.mjs';

/** Pictures of a mockup stay out of Git: a folder of the repository holds them only below `.artifacts`. */
export function mayHoldResults(directory, repository) {
  const [first, ...rest] = relative(resolve(repository), resolve(directory)).split(sep);
  return first === '..' || (first === '.artifacts' && rest.length > 0);
}

const cut = (text, length) => (text.length > length ? `${text.slice(0, length)}…` : text);

const escape = (value) =>
  String(value).replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/"/gu, '&quot;');

const STYLE = `
  body { margin: 24px; font: 15px/1.5 'Pretendard Variable', 'Apple SD Gothic Neo', sans-serif; color: #10131f; background: #f5f6fb }
  h2 { margin: 40px 0 8px; font-size: 20px }
  .pair { display: flex; gap: 16px; align-items: flex-start }
  .pair figure { flex: none; margin: 0 }
  .pair img { display: block; border: 1px solid #e1e4ee; background: #fff }
  table { border-collapse: collapse; margin: 12px 0; background: #fff }
  td, th { border-bottom: 1px solid #e1e4ee; padding: 6px 12px; text-align: left }
  .open { color: #b3261e; font-weight: 600 }`;

const describe = ({ prop, note }) => (note ? `${prop}(${note})` : prop);

function tableRow(difference) {
  const { text, mock, real, why, answer } = difference;
  const cells = [cut(text, 40), describe(difference), mock, real].map(
    (value) => `<td>${escape(value)}</td>`,
  );
  const reason =
    why === undefined
      ? '<td class="open">이유 없음</td>'
      : `<td>${escape(why)} (Owner: ${escape(answer)})</td>`;
  return `<tr>${cells.join('')}${reason}</tr>`;
}

function screenSection({ name, width, rows, error }) {
  const shown = Math.min(width, 640);
  const picture = (side, label) =>
    `<figure><figcaption>${label}</figcaption><img width="${shown}" alt="" src="${encodeURIComponent(`${name}-${side}.png`)}"></figure>`;
  const head = `<h2>${escape(name)} (${width}px)</h2>`;
  if (error) return `${head}<p class="open">재지 못함: ${escape(error)}</p>`;
  const table = rows.length
    ? `<table><tr><th>자리</th><th>무엇</th><th>시안</th><th>실제</th><th>이유와 Owner 답</th></tr>${rows.map(tableRow).join('')}</table>`
    : '<p>다른 값이 없습니다.</p>';
  return `${head}<div class="pair">${picture('mock', '시안')}${picture('real', '실제')}</div>${table}`;
}

export function reportPage(screens, ignored = []) {
  const open = screens.reduce((sum, screen) => sum + unexplained(screen).length, 0);
  return `<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<title>시안 대조</title>
<style>${STYLE}
</style>
<h1>시안 대조</h1>
<p>화면 ${screens.length}개, 이유 없는 차이 ${open}개</p>${ignored.length ? `\n<p>재지 않은 자리: ${escape(ignored.join(', '))}</p>` : ''}
${screens.map(screenSection).join('\n')}
</html>
`;
}

export function reportText(screens) {
  return screens.flatMap((screen) => {
    const title = `## ${screen.name} (${screen.width}px)`;
    if (screen.error) return [`${title}: 재지 못함: ${screen.error}`];
    const open = unexplained(screen);
    if (open.length === 0) return [];
    return [
      title,
      ...open.map(
        (difference) =>
          `- ${cut(difference.text, 30)} | ${describe(difference)} | ${difference.mock} → ${difference.real}`,
      ),
    ];
  });
}
