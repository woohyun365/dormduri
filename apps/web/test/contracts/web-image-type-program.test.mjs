import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

// The Web image runs next build, and next build type-checks the product program (next.config.ts typescript.tsconfigPath,
// tsconfig.product.json), in a build stage that holds only apps/web and the workspace packages the Dockerfile copies.
// A file of that program outside those (a test-only reader of the API's rendered mails, say) builds on a checkout and
// stops the image build in CD, which pull request CI does not run (its Web image task checks the package list only).
const webRoot = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = resolve(webRoot, '../..');
const repoPath = (path) => relative(repoRoot, path).split(sep).join('/');

function imageContext() {
  const dockerfile = readFileSync(resolve(webRoot, 'docker/Dockerfile'), 'utf8');
  const block = dockerfile.match(
    /# BEGIN workspace sources \(web\)[^\n]*\n([\s\S]*?)# END workspace sources \(web\)/u,
  );
  assert.ok(block, 'the Dockerfile has its workspace sources block');
  return [...block[1].matchAll(/^COPY (\S+) \1$/gmu)].map((match) => `${match[1]}/`);
}

function productProgramFiles() {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    resolve(webRoot, 'tsconfig.product.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) =>
        assert.fail(String(diagnostic.messageText)),
    },
  );
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: { ...parsed.options, noEmit: true },
  });
  return program.getSourceFiles().map((file) => repoPath(file.fileName));
}

test('the product type program reads only files the Web image build stage holds', () => {
  const context = imageContext();
  assert.ok(context.includes('apps/web/'), 'the build stage holds apps/web');
  const files = productProgramFiles();
  assert.ok(files.includes('apps/web/src/app/layout.tsx'), 'the program holds the root layout');
  const outside = files.filter(
    (path) =>
      !path.split('/').includes('node_modules') && !context.some((root) => path.startsWith(root)),
  );
  assert.deepEqual(outside, []);
});
