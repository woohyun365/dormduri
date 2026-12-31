import { describe, expect, it } from 'vitest';

import { isPolicyFile, judgePolicyFile, readPolicyFiles } from '@repo/eslint-config/policy-purity';

describe('policy files of apps/api', () => {
  it('판정에 쓸 값은 부르는 쪽이 읽어 넘기고, policy 파일은 DB도 Nest도 쓰지 않는다', () => {
    const files = readPolicyFiles(process.cwd());
    const lines = files.flatMap(({ path, text }) => judgePolicyFile(path, text));

    expect(files.length).toBeGreaterThan(0);
    expect(
      lines,
      `policy 파일이 순수하지 않습니다.\n${lines.join('\n')}\n고치는 방법: DB를 읽는 부분을 query·repository·evaluator·service로 나누고 policy에는 값만 넘깁니다. (docs/architecture/decisions/be.md BE-policy-files-are-pure)`,
    ).toEqual([]);
  });
});

describe('policy 파일 판정', () => {
  it.each([
    ['matching/a/policies/anything.ts', true],
    ['matching/a/season.policy.ts', true],
    ['matching/a/origin-policy.ts', true],
    ['matching/a/participant.prisma-policy.ts', true],
    ['matching/a/nickname-policy.service.ts', false],
    ['matching/a/season.policy.spec.ts', false],
    ['matching/a/policies/season.policy.spec.ts', false],
    ['matching/a/season.ts', false],
  ])('%s: policy 파일인가 %s', (path, expected) => {
    expect(isPolicyFile(path)).toBe(expected);
  });

  it.each([
    ["import { Injectable } from '@nestjs/common';"],
    ["import type { PrismaService } from '#platform/database/prisma.service.js';"],
    ["import { PrismaService } from '../../../platform/database/prisma.service.js';"],
    ["import { findThing } from '@repo/database/sql';"],
    ["import { Prisma } from '@repo/database/client';"],
    ["import type { PrismaClient } from '@repo/database/client';"],
    ["import { type Prisma, PrismaClient } from '@repo/database/client';"],
    [
      "import type { Prisma } from '@repo/database/client';\nexport const read = (tx: Prisma.TransactionClient) => tx;",
    ],
    ["import { readMember } from '@repo/account-data-access';"],
    ["import { ThingRepository } from '../persistence/thing.repository.js';"],
    ["import { findThing } from '../queries/thing.query.js';"],
    ["export { findThing } from '../queries/thing.query.js';"],
    ["export * from '../queries/thing.query.js';"],
    ["export const load = () => import('../application/thing.service.js');"],
  ])('순수하지 않다: %s', (text) => {
    expect(judgePolicyFile('a/policies/a.policy.ts', text)).toHaveLength(1);
  });

  it.each([
    ["import type { Prisma } from '@repo/database/client';\ntype A = Prisma.InputJsonValue;"],
    ["import { type Prisma } from '@repo/database/client';\ntype A = Prisma.UserWhereInput;"],
    ["import { UserRole } from '@repo/database/enums';"],
    ["import type { Row } from '../persistence/thing.repository.js';"],
    ["import { thingErrors } from '../errors/thing.errors.js';"],
    ["import { other } from './other.policy.js';"],
  ])('순수하다: %s', (text) => {
    expect(judgePolicyFile('a/policies/a.policy.ts', text)).toEqual([]);
  });
});
