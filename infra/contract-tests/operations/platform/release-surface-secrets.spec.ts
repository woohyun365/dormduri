import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(process.cwd(), '../..');

// The two release-surface cases of the API Lightsail secret delivery contract
// (apps/api/test/operations/platform/lightsail-secret-delivery.spec.ts). They read only workflows and deploy files, and the
// API runtime candidate (compose and nginx) that moved from infra/deploy to infra/rehearsal stays in the scan.
describe('Lightsail secret delivery contract', () => {
  it('keeps long-lived AWS access key assignments out of committed release surfaces', () => {
    const releaseSurfaces = [
      '.github',
      'infra/deploy',
      'infra/rehearsal/compose.api.yml',
      'infra/rehearsal/nginx',
    ];
    const files = spawnSync('git', ['ls-files', ...releaseSurfaces], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .stdout.split(/\r?\n/u)
      .filter(Boolean);
    const violations = files.filter((path) => {
      const content = readFileSync(join(repoRoot, path), 'utf8');
      return /(?:AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY)\s*[:=]\s*[^\s#]+/u.test(content);
    });

    expect(violations).toEqual([]);
  });

  it('keeps materialized bundles out of CI artifact upload paths', () => {
    const workflowFiles = spawnSync('git', ['ls-files', '.github/workflows'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .stdout.split(/\r?\n/u)
      .filter(Boolean);
    const violations = workflowFiles.filter((path) => {
      const content = readFileSync(join(repoRoot, path), 'utf8');
      return /upload-artifact[\s\S]{0,500}(?:secret-bundle|\/var\/lib\/dormduri\/secrets)/u.test(
        content,
      );
    });

    expect(violations).toEqual([]);
  });
});
