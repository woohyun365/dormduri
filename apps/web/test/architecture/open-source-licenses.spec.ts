import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  browserPackages,
  noticeFile,
  packageDirectory,
  renderNotice,
  writeOpenSourceLicenses,
} from '../../scripts/write-open-source-licenses.mjs';

const mit = (quote = '"') => `Permission is hereby granted, free of charge, to any person.

THE SOFTWARE IS PROVIDED ${quote}AS IS${quote}, OUT OF THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
const apache = (holder: string) => `                 Apache License
           Version 2.0, January 2004

   2. Grant of Copyright License.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

   Copyright [yyyy] [name of copyright owner]
   ${holder}
`;
const store = 'node_modules/.pnpm';
const next = `${store}/next@16.0.0_react@19.0.0/node_modules/next`;
const installed: Record<string, string> = {
  [`${store}/a@1.0.0/node_modules/a/LICENSE`]: `MIT License\n\nCopyright (c) 2020 Ann\n\n${mit()}\n`,
  [`${store}/@scope+b@2.0.0/node_modules/@scope/b/license.md`]: `(The MIT License)\n\nCopyright (c) 2021 Ben\n\n${mit("'").replaceAll('\n', ' ')}\n\nA word of its own.\n`,
  [`${store}/c@3.0.0/node_modules/c/LICENSE`]: apache('Copyright 2022 Cho'),
  [`${next}/dist/compiled/react/LICENSE`]: `MIT License\n\nCopyright (c) Meta Platforms, Inc.\n\n${mit()}\n`,
  [`${store}/styles@1.0.0/node_modules/styles/LICENSE`]: `MIT License\n\nCopyright (c) Eun\n\n${mit()}\n`,
  [`${store}/server-only@1.0.0/node_modules/server-only/LICENSE`]: `MIT License\n\nCopyright (c) 2023 Dan\n\n${mit()}\n`,
};
const from = (file: string) => `turbopack:///[project]/${file}`;
const sources = [
  from('apps/web/src/app/page.tsx'),
  from(`${store}/a@1.0.0/node_modules/a/index.js`),
  from(`${store}/a@1.0.0/node_modules/shared/src/build.ts`),
  from(`${store}/c@3.0.0/node_modules/c/index.js`),
];

// The notice file of the packages in the browser's files: written from the build's own source maps right after it.
describe('open source notice file', () => {
  let root = '';
  let staticRoot = '';
  const write = (file: string, content: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  };
  const run = (keepSourceMaps = false) =>
    writeOpenSourceLicenses({ staticRoot, root, keepSourceMaps });
  const notice = () => readFileSync(path.join(staticRoot, noticeFile), 'utf8');

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'web-licenses-'));
    staticRoot = path.join(root, 'static');
    for (const [file, content] of Object.entries(installed)) write(file, content);
    write('static/chunks/one.js', 'run();\n//# sourceMappingURL=one.js.map');
    write('static/chunks/one.js.map', JSON.stringify({ sources }));
    write('static/chunks/two.css', 'a{}\n/*# sourceMappingURL=two.css.map*/\n');
    // An index map, as Turbopack writes for a chunk of several parts.
    const parts = [
      from(`${store}/@scope+b@2.0.0/node_modules/@scope/b/index.js`),
      from(`${next}/dist/compiled/react/index.js`),
      from('apps/web/src/app/globals.css'),
    ];
    write('apps/web/src/app/globals.css', "@import '../styles/all.css';\na{}\n");
    write('apps/web/src/styles/all.css', "@import 'styles/base.css';\n");
    mkdirSync(path.join(root, 'apps/web/node_modules'), { recursive: true });
    symlinkSync(
      path.join(root, store, 'styles@1.0.0/node_modules/styles'),
      path.join(root, 'apps/web/node_modules/styles'),
    );
    write(
      'static/chunks/two.css.map',
      JSON.stringify({ sections: parts.map((part) => ({ map: { sources: [part] } })) }),
    );
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('names the packages whose modules or stylesheets went to the browser, and no other', () => {
    expect(browserPackages(staticRoot, root).map(({ name }) => name)).toEqual([
      '@scope/b',
      'a',
      'c',
      'react',
      'styles',
    ]);
    run();
    expect(notice()).not.toContain('server-only');
  });

  it('holds a shared text once, under each package with its own copyright line', () => {
    run();
    const [shared, own, ...rest] = notice().split(`${'-'.repeat(80)}`);
    expect(rest).toEqual([]);
    expect(shared).toContain('@scope/b\nCopyright (c) 2021 Ben\n\nA word of its own.\n\n');
    expect(shared).toContain('a\nCopyright (c) 2020 Ann\n\n');
    expect(shared).toContain('react\nCopyright (c) Meta Platforms, Inc.\n\n');
    expect(shared!.match(/Permission is hereby granted/g)).toHaveLength(1);
    expect(own).toContain('c\nCopyright 2022 Cho\n\n');
    expect(own).toMatch(/Apache License[^]*END OF TERMS AND CONDITIONS\n$/);
    expect(own).not.toContain('[yyyy]');
  });

  it('puts packages of one holder on one line', () => {
    const entry = { copyright: 'Copyright (c) 2020 Ann', text: 'Do as you like.' };
    expect(
      renderNotice([
        { name: 'a', ...entry },
        { name: 'b', ...entry },
      ]),
    ).toBe('a, b\nCopyright (c) 2020 Ann\n\nDo as you like.\n');
  });

  it('fails the build rather than write an empty file or leave a package without its lines', () => {
    const license = `${store}/a@1.0.0/node_modules/a/LICENSE`;
    write(license, `MIT License\n\n${mit()}\n`);
    expect(run).toThrow('저작권 줄이 없습니다: a');
    write(license, 'MIT License\n\nCopyright (c) 2020 Ann\n');
    expect(run).toThrow('허락 글이 없습니다: a');
    rmSync(path.join(root, license));
    expect(run).toThrow('라이선스 파일이 없습니다: a');
    expect(existsSync(path.join(staticRoot, noticeFile))).toBe(false);

    expect(() => renderNotice([])).toThrow();
    expect(() => packageDirectory(from('node_modules/loose/index.js'))).toThrow();
    for (const file of readdirSync(path.join(staticRoot, 'chunks'))) {
      if (file.endsWith('.map')) rmSync(path.join(staticRoot, 'chunks', file));
    }
    expect(run).toThrow('source map이 없습니다');
  });

  it('leaves no source map in the browser files unless the build keeps them', () => {
    run(true);
    expect(existsSync(path.join(staticRoot, 'chunks/one.js.map'))).toBe(true);
    run();
    expect(readdirSync(path.join(staticRoot, 'chunks')).sort()).toEqual(['one.js', 'two.css']);
    expect(readFileSync(path.join(staticRoot, 'chunks/one.js'), 'utf8')).toBe('run();');
    expect(readFileSync(path.join(staticRoot, 'chunks/two.css'), 'utf8')).toBe('a{}');
  });

  it('runs right after the build, which makes the source maps it reads', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts['ci:build']).toMatch(
      /^next build && node .*scripts\/write-open-source-licenses\.mjs$/,
    );
    expect(scripts.dev).toBe('next dev');
    expect(readFileSync('next.config.ts', 'utf8')).toContain('productionBrowserSourceMaps: true');
  });
});
