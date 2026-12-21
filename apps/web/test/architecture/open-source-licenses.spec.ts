import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  toLicenseEntries,
  writeOpenSourceLicenses,
} from '../../scripts/write-open-source-licenses.mjs';
import { readOpenSourceLicenses } from '@/settings/server/openSourceLicenses';

const report = {
  MIT: [
    { name: 'react', versions: ['19.3.0'], paths: ['/home/someone/react'], license: 'MIT' },
    { name: '@scope/b', versions: ['2.0.0', '1.0.0'], license: 'MIT' },
  ],
  'Apache-2.0': [{ name: 'aria', versions: ['3.1.0'], license: 'Apache-2.0', author: 'Someone' }],
};
const entries = [
  { name: '@scope/b', version: '1.0.0', license: 'MIT' },
  { name: '@scope/b', version: '2.0.0', license: 'MIT' },
  { name: 'aria', version: '3.1.0', license: 'Apache-2.0' },
  { name: 'react', version: '19.3.0', license: 'MIT' },
];

// The open source license list: the script writes it before the build and the page reads it during the build.
describe('open source license list', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'web-licenses-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the name, version and license only, a line per version in a fixed order', () => {
    expect(toLicenseEntries(report)).toEqual(entries);
  });

  it('fails instead of writing an empty or incomplete list', () => {
    expect(() => toLicenseEntries({})).toThrow();
    expect(() =>
      toLicenseEntries({ MIT: [{ name: 'a', versions: ['1'], license: '' }] }),
    ).toThrow();
  });

  it('writes the file the page reads', async () => {
    writeOpenSourceLicenses({ root, readReport: () => JSON.stringify(report) });

    await expect(readOpenSourceLicenses(root)).resolves.toEqual(entries);
  });

  it('fails the page when the file is missing or broken', async () => {
    await expect(readOpenSourceLicenses(root)).rejects.toThrow();

    writeOpenSourceLicenses({ root, readReport: () => JSON.stringify(report) });
    const file = path.join(root, '.generated', 'open-source-licenses.json');
    for (const broken of ['[]', '{}', '[{"name":"a","version":"1"}]']) {
      writeFileSync(file, broken);
      await expect(readOpenSourceLicenses(root)).rejects.toThrow();
    }
  });

  it('runs before the build and the development server', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    const step = 'node scripts/write-open-source-licenses.mjs && ';
    expect(scripts['ci:build']).toBe(`${step}next build`);
    expect(scripts.dev).toBe(`${step}next dev`);
  });
});
