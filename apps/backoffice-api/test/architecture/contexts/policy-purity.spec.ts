import { describe, expect, it } from 'vitest';

import { judgePolicyFile, readPolicyFiles } from '@repo/eslint-config/policy-purity';

// What counts as a policy file and as impure is tested beside the same check of the user API
// (apps/api/test/architecture/contexts/policy-purity.spec.ts).
describe('policy files of apps/backoffice-api', () => {
  it('판정에 쓸 값은 부르는 쪽이 읽어 넘기고, policy 파일은 DB도 Nest도 쓰지 않는다', () => {
    const files = readPolicyFiles(process.cwd());
    const lines = files.flatMap(({ path, text }) => judgePolicyFile(path, text));

    expect(files.length).toBeGreaterThan(0);
    expect(
      lines,
      `policy 파일이 순수하지 않습니다.\n${lines.join('\n')}\n고치는 방법: DB를 읽는 부분을 service나 query로 나누고 policy에는 값만 넘깁니다. (docs/architecture/decisions/be.md BE-policy-files-are-pure)`,
    ).toEqual([]);
  });
});
