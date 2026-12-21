import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Writes the list the page /settings/about/licenses draws (src/settings/server/openSourceLicenses.ts): every package the
// web app's production dependencies install, one line per version, from pnpm's own license report. It runs before
// `next build` and `next dev`, reads only the installed packages and fails rather than write an empty list.
const webRoot = fileURLToPath(new URL('..', import.meta.url));

const compare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

/** pnpm's report ({ license: [{ name, versions, license, … }] }) as sorted { name, version, license } entries. */
export function toLicenseEntries(report) {
  const entries = Object.values(report)
    .flat()
    .flatMap(({ name, versions, license }) =>
      versions.map((version) => ({ name, version, license })),
    )
    .sort((left, right) => compare(left.name, right.name) || compare(left.version, right.version));
  if (entries.length === 0)
    throw new Error('pnpm licenses가 package를 하나도 돌려주지 않았습니다.');
  const incomplete = entries.find(({ name, version, license }) => !name || !version || !license);
  if (incomplete) throw new Error(`라이선스 항목이 비었습니다: ${JSON.stringify(incomplete)}`);
  return entries;
}

export function writeOpenSourceLicenses({ root = webRoot, readReport = readPnpmReport } = {}) {
  const entries = toLicenseEntries(JSON.parse(readReport(root)));
  const target = path.join(root, '.generated', 'open-source-licenses.json');
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(entries, null, 2)}\n`);
  return { target, count: entries.length };
}

function readPnpmReport(root) {
  return execFileSync('pnpm', ['licenses', 'list', '--json', '--prod', '--filter', 'web'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { target, count } = writeOpenSourceLicenses();
  console.log(`오픈소스 라이선스 ${count}개를 ${path.relative(webRoot, target)}에 썼습니다.`);
}
