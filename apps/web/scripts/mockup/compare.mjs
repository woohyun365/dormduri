// Compares mockup HTML with the built screen, value by value, and writes a side-by-side page. Run it in apps/web:
//   node scripts/mockup/compare.mjs <jobs.json> --out <directory> [--storybook <static build>] [--only <name>]
// The form of jobs.json and what to do with a difference: src/screens/mockup-guide.md. Exit code: 0, 1 when a difference has
// no reason and Owner answer, 2 when a screen could not be measured or the jobs file is wrong.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  inPairs,
  launch,
  measure,
  openAddress,
  openMockup,
  openPage,
  openStory,
  serveDirectory,
  settle,
  WEB_ROOT,
} from './browser.mjs';
import { compareScreens, configProblems, exitCodeOf, judge, unexplained } from './diff.mjs';
import { mayHoldResults, reportPage, reportText } from './report.mjs';

async function openReal(page, job, { base, storybook, palette }) {
  if (job.steps) {
    const { default: steps } = await import(pathToFileURL(resolve(base, job.steps)).href);
    await steps(page, storybook?.address);
  } else if (job.url) await openAddress(page, job.url);
  else await openStory(page, storybook.address, job.story, palette);
  await settle(page, job.wait ?? 800);
}

async function measureJob(browser, job, setup) {
  const palette = job.palette ?? 'light';
  const page = await openPage(browser, { width: job.width, height: job.height, palette });
  const picture = (side) =>
    page.screenshot({
      path: join(setup.out, `${job.name}-${side}.png`),
      fullPage: job.fullPage !== false,
    });
  try {
    await openMockup(page, job.mock, setup.base);
    if (job.mockScript) {
      await page.evaluate(job.mockScript);
      await settle(page, 500);
    }
    await picture('mock');
    const mock = await measure(page, setup.ignore);

    await openReal(page, job, { ...setup, palette });
    await picture('real');
    const real = await measure(page, setup.ignore);
    return { name: job.name, width: job.width, rows: compareScreens(mock, real) };
  } catch (error) {
    return { name: job.name, width: job.width, rows: [], error: error.message.split('\n')[0] };
  } finally {
    await page.context().close();
  }
}

async function measureAll(jobs, setup) {
  const browser = await launch();
  try {
    return await inPairs(jobs, (job) => measureJob(browser, job, setup));
  } finally {
    await browser.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      storybook: { type: 'string', default: join(WEB_ROOT, 'storybook-static') },
      only: { type: 'string' },
    },
  });
  if (positionals.length !== 1) throw new Error('jobs.json 하나를 적습니다.');
  if (!values.out) throw new Error('결과를 둘 폴더(--out)를 적습니다.');
  if (!mayHoldResults(values.out, join(WEB_ROOT, '../..')))
    throw new Error('저장소 안에서는 결과 폴더(--out)를 .artifacts 아래로 적습니다.');
  const file = resolve(positionals[0]);
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const problems = configProblems(config);
  if (problems.length > 0) throw new Error(`${file}\n- ${problems.join('\n- ')}`);
  const jobs = config.jobs.filter(({ name }) => values.only === undefined || name === values.only);
  if (jobs.length === 0) throw new Error(`이름이 ${values.only}인 화면이 없습니다.`);

  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  let storybook;
  if (jobs.some(({ story, steps }) => story || steps)) {
    const built = statSync(join(values.storybook, 'index.json'), { throwIfNoEntry: false });
    // Steps may open a running app instead, so only a story needs the build.
    if (!built && jobs.some(({ story }) => story))
      throw new Error(`Storybook build가 없습니다: ${values.storybook}`);
    if (built) {
      console.log(`Storybook build: ${built.mtime.toLocaleString('ko-KR')}`);
      storybook = await serveDirectory(values.storybook);
    }
  }

  const ignored = config.ignore ?? [];
  let measured;
  try {
    const setup = { base: dirname(file), ignore: ignored, out, storybook };
    measured = await measureAll(jobs, setup);
  } finally {
    storybook?.close();
  }

  const { screens, unused } = judge(config, measured);
  const failed = screens.filter(({ error }) => error).length;
  writeFileSync(join(out, 'result.json'), `${JSON.stringify(screens, null, 2)}\n`);
  writeFileSync(join(out, 'compare.html'), reportPage(screens, ignored));
  for (const line of reportText(screens)) console.log(line);
  if (ignored.length > 0) console.log(`재지 않은 자리: ${ignored.join(', ')}`);
  // A line may belong to a screen that was left out or could not be measured.
  if (values.only === undefined && failed === 0)
    for (const line of unused) console.log(`쓰이지 않은 줄(지웁니다): ${JSON.stringify(line)}`);
  const open = screens.reduce((sum, screen) => sum + unexplained(screen).length, 0);
  console.log(
    `화면 ${screens.length}개, 이유 없는 차이 ${open}개, 재지 못한 화면 ${failed}개: ${join(out, 'compare.html')}`,
  );
  return exitCodeOf(screens);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`시안 대조를 하지 못했습니다: ${error.message}`);
  process.exitCode = 2;
}
