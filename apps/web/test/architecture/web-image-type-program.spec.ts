import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// The Web image runs next build, and next build type-checks the product program (next.config.ts typescript.tsconfigPath,
// tsconfig.product.json), in a build stage that holds only apps/web and the workspace packages the Dockerfile copies.
// A file of that program outside those (a test-only reader of the API's rendered mails, say) builds on a checkout and
// stops the image build in CD, which pull request CI does not run (its Web image task checks the package list only).
const webRoot = fileURLToPath(new URL('../..', import.meta.url));
const repoRoot = resolve(webRoot, '../..');
const repoPath = (path: string) => relative(repoRoot, path).split(sep).join('/');

function imageContext() {
  const dockerfile = readFileSync(resolve(webRoot, 'docker/Dockerfile'), 'utf8');
  const block = dockerfile.match(
    /# BEGIN workspace sources \(web\)[^\n]*\n([\s\S]*?)# END workspace sources \(web\)/u,
  );
  if (!block?.[1]) throw new Error('the Dockerfile has no workspace sources block');
  return [...block[1].matchAll(/^COPY (\S+) \1$/gmu)].map((match) => `${match[1]}/`);
}

function productProgramFiles() {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    resolve(webRoot, 'tsconfig.product.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    },
  );
  if (!parsed) throw new Error('tsconfig.product.json does not parse');
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: { ...parsed.options, noEmit: true },
  });
  return program.getSourceFiles().map((file) => repoPath(file.fileName));
}

describe('Web image build stage', { timeout: 60_000 }, () => {
  it('the product type program reads only files the Web image build stage holds', () => {
    const context = imageContext();
    expect(context).toContain('apps/web/');
    const files = productProgramFiles();
    expect(files).toContain('apps/web/src/app/layout.tsx');
    const outside = files.filter(
      (path) =>
        !path.split('/').includes('node_modules') && !context.some((root) => path.startsWith(root)),
    );
    expect(outside).toEqual([]);
  });
});
