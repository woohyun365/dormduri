// Checks mockup HTML against the tokens and the reading limits before anyone chooses from it. Run it in apps/web:
//   node scripts/mockup/check.mjs <mockup.html ...> [--width 390] [--palette dark] [--ignore <selector>]
// What it prints and when to run it: src/screens/mockup-guide.md. Exit code: 0, 1 when letters lack contrast, 2 when a
// mockup could not be read.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';

import { inPairs, launch, measure, openMockup, openPage, TOKENS_CSS } from './browser.mjs';
import { checkMockups, readTokens } from './values.mjs';

const TITLES = {
  contrast: '대비가 모자란 글 (고친 뒤에 보입니다)',
  unmeasured: '대비를 재지 못한 글 (눈과 다른 도구로 봅니다)',
  targets: '24px보다 낮은 누르는 곳',
  sizes: 'token에 없는 글자 크기',
  colors: 'token에 없는 글자색',
  radii: 'token에 없는 모서리',
  parts: '단추 모양과 칸의 값 (같은 부품이 여러 값이면 하나로 정합니다)',
};

function list(values, limit) {
  const rest = values.length - limit;
  return values.slice(0, limit).join(', ') + (rest > 0 ? ` 외 ${rest}` : '');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      width: { type: 'string', default: '1280' },
      palette: { type: 'string', default: 'light' },
      ignore: { type: 'string', multiple: true, default: [] },
    },
  });
  if (positionals.length === 0) throw new Error('시안 HTML을 하나 이상 적습니다.');
  const width = Number(values.width);
  if (!Number.isInteger(width) || width <= 0) throw new Error(`폭이 아닙니다: ${values.width}`);
  const tokens = readTokens(readFileSync(TOKENS_CSS, 'utf8'), values.palette);

  const browser = await launch();
  let screens;
  try {
    screens = await inPairs(positionals, async (path) => {
      const page = await openPage(browser, { width, palette: values.palette });
      await openMockup(page, path);
      const items = await measure(page, values.ignore);
      await page.context().close();
      return { name: basename(path).replace(/\.html(?=\?|$)/u, ''), items };
    });
  } finally {
    await browser.close();
  }

  const findings = checkMockups(screens, tokens);
  for (const [group, title] of Object.entries(TITLES)) {
    console.log(`## ${title}`);
    if (findings[group].length === 0) console.log('- 없음');
    for (const { value, screens: names, examples } of findings[group]) {
      const example = examples.length ? ` 예: ${list(examples, 4)}` : '';
      console.log(`- ${value} [${list(names, 4)}]${example}`);
    }
  }
  console.log(
    `시안 ${screens.length}개, 폭 ${width}, 대비가 모자란 색 짝 ${findings.contrast.length}개`,
  );
  return findings.contrast.length > 0 ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`시안 검사를 하지 못했습니다: ${error.message.split('\n')[0]}`);
  process.exitCode = 2;
}
