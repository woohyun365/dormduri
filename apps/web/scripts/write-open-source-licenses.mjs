import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Writes the one notice file of the open source packages in the browser's files. It runs right after `next build`:
// the build's browser source maps name every module and stylesheet that went out, so a package that only the server
// uses is not in the file. A license text stands once, under the names and copyright lines of the packages that share it.
//
// The fonts and the old browsers' polyfill are not in it: their files carry their own copyright and license lines.
// The source maps are only read here. Unless the build is one that keeps them for the error tracker
// (src/observability/sentry/build-config.ts), they and the comments that name them are taken out again.
const webRoot = fileURLToPath(new URL('..', import.meta.url));
const workspaceRoot = path.resolve(webRoot, '../..');

/** Its place under `.next/static`; the browser's address is `/_next/static/open-source-licenses.txt`. */
export const noticeFile = 'open-source-licenses.txt';

const filesOf = (root, ending) =>
  readdirSync(root, { recursive: true })
    .filter((name) => name.endsWith(ending))
    .sort()
    .map((name) => path.join(root, name));

const sourcesOf = (map) => [
  ...(map.sources ?? []),
  ...(map.sections ?? []).flatMap((section) => sourcesOf(section.map ?? {})),
];

/** The installed package a source belongs to, as its directory under the workspace; null for the workspace's own. */
export function packageDirectory(source) {
  if (!source.includes('node_modules/')) return null;
  // A package's directory in pnpm's store: its name, a `+` for the `/` of a scope, and its version. What the package
  // was built from may name directories that are not installed, so only the store's own name counts.
  const stored = /node_modules\/\.pnpm\/((@[^+/]+)\+)?([^@/]+)@[^/]+\//.exec(source);
  if (!stored) throw new Error(`어느 package의 것인지 알 수 없는 source입니다: ${source}`);
  const name = stored[2] ? `${stored[2]}/${stored[3]}` : stored[3];
  const directory = `${stored[0]}node_modules/${name}`;
  // Next.js carries copies of other packages (React too), each with its own license beside it.
  const copied = /\/next\/dist\/compiled\/((?:@[^/]+\/)?[^/]+)\//.exec(source);
  return copied ? `${directory}/dist/compiled/${copied[1]}` : directory;
}

/**
 * The packages a stylesheet of the workspace takes in with `@import`. A source map names only the stylesheet that
 * imports, though the package's rules go out with it.
 */
function importedPackages(source, root) {
  const stylesheet = /\[project\]\/(.+\.css)$/.exec(source)?.[1];
  if (!stylesheet || stylesheet.includes('node_modules/')) return [];
  const within = path.dirname(stylesheet);
  const imports = readFileSync(path.join(root, stylesheet), 'utf8').matchAll(
    /@import\s+(?:url\()?["']([^"']+)["']/g,
  );
  return [...imports].flatMap(([, target]) => {
    if (/^(?:https?:)?\/\//.test(target)) return [];
    if (target.startsWith('.')) {
      return importedPackages(`[project]/${path.join(within, target)}`, root);
    }
    const name = /^(?:@[^/]+\/)?[^/]+/.exec(target)[0];
    for (let at = within; ; at = path.dirname(at)) {
      const installed = path.join(root, at, 'node_modules', name);
      if (existsSync(installed)) {
        return [path.relative(realpathSync(root), realpathSync(installed))];
      }
      if (at === '.') throw new Error(`stylesheet가 가져오는 package가 없습니다: ${name}`);
    }
  });
}

/** Every package in the browser's files: `{ name, directory }` in a fixed order. */
export function browserPackages(staticRoot, root) {
  const maps = filesOf(staticRoot, '.map');
  if (maps.length === 0) throw new Error(`browser source map이 없습니다: ${staticRoot}`);
  const directories = new Set(
    maps
      .flatMap((file) => sourcesOf(JSON.parse(readFileSync(file, 'utf8'))))
      .flatMap((source) => [packageDirectory(source), ...importedPackages(source, root)])
      .filter((directory) => directory !== null),
  );
  return [...directories]
    .map((directory) => ({ name: /((?:@[^/]+\/)?[^/]+)$/.exec(directory)[1], directory }))
    .sort((left, right) => (left.directory < right.directory ? -1 : 1));
}

const copyrightLine = /^(?:copyright\b.*\d|copyright \(c\) |©|\(c\) \d)/i;
const titleLine = /^\(?(?:the )?(?:mit|isc|bsd)\b[^.]*$/i;

/** A license file as its copyright lines, the text that other packages may share and a note of the package's own. */
export function splitLicense(source) {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const copyright = [];
  let start = 0;
  for (; start < lines.length; start += 1) {
    const line = lines[start].trim();
    if (copyrightLine.test(line)) copyright.push(line);
    else if (line && !titleLine.test(line)) break;
  }
  const whole = lines.slice(start).join('\n').trimEnd();
  // The Apache License ends here; what follows says how to use it and holds the package's own copyright line.
  const apache = /^[^]*?END OF TERMS AND CONDITIONS/.exec(whole)?.[0];
  if (apache) {
    const after = whole.slice(apache.length).split('\n');
    const own = after.map((line) => line.trim()).filter((line) => copyrightLine.test(line));
    return { copyright: [...copyright, ...own], text: apache, note: '' };
  }
  // The MIT License ends here; what a package says after it is its own.
  const mit = /^Permission is hereby[^]*?OTHER DEALINGS\s+IN\s+THE\s+SOFTWARE\./.exec(whole)?.[0];
  return { copyright, text: mit ?? whole, note: mit ? whole.slice(mit.length).trim() : '' };
}

function readLicense({ name, directory }, root) {
  const absolute = path.join(root, directory);
  const file = existsSync(absolute)
    ? readdirSync(absolute).find((entry) => /^licen[cs]e(?:\.(?:md|txt))?$/i.test(entry))
    : undefined;
  if (!file) throw new Error(`라이선스 파일이 없습니다: ${name}`);
  const { copyright, text, note } = splitLicense(readFileSync(path.join(absolute, file), 'utf8'));
  if (copyright.length === 0) throw new Error(`저작권 줄이 없습니다: ${name}`);
  if (!text) throw new Error(`허락 글이 없습니다: ${name}`);
  return { name, copyright: [copyright.join('\n'), note].filter(Boolean).join('\n\n'), text };
}

// Line breaks, letter case and the shape of the quotation marks do not make another text.
const sameText = (text) =>
  text
    .replaceAll(/[“”"'‘’`*]/g, "'")
    .replaceAll(/\s+/g, ' ')
    .toLowerCase();

/** The file's whole text for `{ name, copyright, text }` entries. */
export function renderNotice(licenses) {
  if (licenses.length === 0) throw new Error('고지할 package가 없습니다.');
  const texts = new Map();
  for (const { name, copyright, text } of licenses) {
    const key = sameText(text);
    if (!texts.has(key)) texts.set(key, { text, holders: new Map() });
    const { holders } = texts.get(key);
    holders.set(copyright, new Set(holders.get(copyright)).add(name));
  }
  return [...texts.values()]
    .map(({ text, holders }) =>
      [...[...holders].map(([line, names]) => `${[...names].join(', ')}\n${line}`), text].join(
        '\n\n',
      ),
    )
    .join(`\n\n${'-'.repeat(80)}\n\n`)
    .concat('\n');
}

/** Takes the source maps out of the browser's files, with the comments that name them. */
export function dropSourceMaps(staticRoot) {
  for (const file of filesOf(staticRoot, '.map')) rmSync(file);
  for (const file of [...filesOf(staticRoot, '.js'), ...filesOf(staticRoot, '.css')]) {
    const source = readFileSync(file, 'utf8');
    const without = source
      .replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '')
      .replace(/\n?\/\*# sourceMappingURL=[^*]+\*\/\s*$/, '');
    if (without !== source) writeFileSync(file, without);
  }
}

export function writeOpenSourceLicenses({
  staticRoot = path.join(webRoot, '.next/static'),
  root = workspaceRoot,
  keepSourceMaps,
}) {
  const packages = browserPackages(staticRoot, root);
  const target = path.join(staticRoot, noticeFile);
  writeFileSync(target, renderNotice(packages.map((entry) => readLicense(entry, root))));
  if (!keepSourceMaps) dropSourceMaps(staticRoot);
  return { target, count: packages.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { resolveSentryBuildConfig } = await import('../src/observability/sentry/build-config.ts');
  const { target, count } = writeOpenSourceLicenses({
    keepSourceMaps: resolveSentryBuildConfig(process.env).sourceMapsEnabled,
  });
  console.log(`package ${count}개의 고지를 ${path.relative(webRoot, target)}에 썼습니다.`);
}
