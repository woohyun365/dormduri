import { describe, expect, it } from 'vitest';

import { isPolicyFile, judgePolicyFile, judgePolicyFiles } from '@repo/eslint-config/policy-purity';

describe('policy files of apps/api', () => {
  it('판정에 쓸 값은 부르는 쪽이 읽어 넘기고, policy 파일은 DB도 Nest도 쓰지 않는다', () => {
    const { count, lines } = judgePolicyFiles(process.cwd());

    expect(count).toBeGreaterThan(0);
    expect(
      lines,
      `policy 파일이 순수하지 않습니다.\n${lines.join('\n')}\n고치는 방법: DB를 읽는 부분을 query·repository·evaluator·service로 나누고 policy에는 값만 넘깁니다. (docs/architecture/decisions/be.md be.arch.pure-policy)`,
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

  // Files a policy may call, by path under src/. Their names tell nothing of what they do.
  const app: Record<string, string> = {
    'a/thing/reads.ts':
      "import type { Prisma } from '@repo/database/client';\nexport const thingWhere = { deletedAt: null } as const;\nexport const readers = { find: () => 1 };\nexport const named = { find };\nexport const find = (tx: Prisma.TransactionClient) => tx;",
    'a/thing/connected.ts':
      "import type { PrismaService } from '#platform/database/prisma.service.js';\nexport const find = (prisma: PrismaService) => prisma;",
    'a/thing/provider.ts':
      "import { Injectable } from '@nestjs/common';\n@Injectable()\nexport class Thing {}",
    'a/thing/through.ts': "import { find } from './reads.js';\nexport const load = () => find;",
    'a/thing/index.ts': "export { find } from './reads.js';\nexport * from './through.js';",
    'a/thing/repository.ts':
      'export interface Row {\n  id: string;\n}\nexport const size = (rows: Row[]) => rows.length;',
    'a/thing/client.ts':
      "import type { Prisma } from '@repo/database/client';\nimport type { PrismaService as Service } from '#platform/database/prisma.service.js';\nimport type { ThingClient as Library } from '@repo/thing-data-access';\nexport type ThingClient = Pick<Prisma.TransactionClient, 'thing'>;\nexport type Connected = Service;\nexport type FromLibrary = Library;\nexport interface Input {\n  client?: ThingClient;\n}\nexport class ThingRepository {\n  constructor(private readonly prisma: Service) {}\n}\nexport type ThingRow = Prisma.ThingGetPayload<object>;\nexport type Found = ReturnType<ThingRepository['find']>;\nexport type Table = Prisma.TransactionClient['thing'];\nexport type Rows = Service['thing'];",
    'a/thing/client-index.ts':
      "export * from './client.js';\nexport type { ThingClient as Renamed } from './client.js';",
    'a/thing/takes-client.ts':
      "import type { ThingClient } from './client.js';\nexport const count = (client: ThingClient) => client;",
    'a/errors.ts':
      "import { ConflictException } from '@nestjs/common';\nexport const taken = () => new ConflictException();",
  };
  const judge = (text: string, path = 'a/policies/a.policy.ts') =>
    judgePolicyFile(path, text, (called) => app[called]);

  it.each([
    ["import { Injectable } from '@nestjs/common';"],
    ["import type { PrismaService } from '#platform/database/prisma.service.js';"],
    ["import { PrismaService } from '../../platform/database/prisma.service.js';"],
    ["import { findThing } from '@repo/database/sql';"],
    ["import { Prisma } from '@repo/database/client';"],
    ["import type { PrismaClient } from '@repo/database/client';"],
    ["import type * as database from '@repo/database/client';"],
    ["import { type Prisma, PrismaClient } from '@repo/database/client';"],
    [
      "import type { Prisma } from '@repo/database/client';\nexport const read = (tx: Prisma.TransactionClient) => tx;",
    ],
    ["import { readMember } from '@repo/account-data-access';"],
    ["import { find } from '../thing/reads.js';"],
    ["import { thingWhere, find } from '../thing/reads.js';"],
    ["import { readers } from '../thing/reads.js';"],
    ["import { named } from '../thing/reads.js';"],
    ["import type { ThingClient } from '@repo/thing-data-access';"],
    ["import type { ThingClient } from '../thing/client.js';"],
    ["import type { Connected } from '../thing/client.js';"],
    ["import type { FromLibrary } from '../thing/client.js';"],
    ["import type { Input } from '../thing/client.js';"],
    ["import type { ThingRepository } from '../thing/client.js';"],
    ["import type { Table } from '../thing/client.js';"],
    ["import type { Rows } from '../thing/client.js';"],
    ["import type { ThingClient } from '../thing/client-index.js';"],
    ["import type { Renamed } from '../thing/client-index.js';"],
    ["import type * as thing from '../thing/client.js';"],
    ["type Client = import('../thing/client.js').ThingClient;"],
    ["import { count } from '../thing/takes-client.js';"],
    ["import { find } from '#a/thing/connected.js';"],
    ["import { Thing } from '../thing/provider.js';"],
    ["import { load } from '../thing/through.js';"],
    ["export { find } from '../thing/index.js';"],
    ["export * from '../thing/reads.js';"],
    ["export const load = () => import('../thing/reads.js');"],
  ])('순수하지 않다: %s', (text) => {
    expect(judge(text)).toHaveLength(1);
  });

  it.each([
    ["import type { PrismaService } from '../../database/prisma.service.js';"],
    ["import databaseConfig from '../../database/database.config.js';"],
  ])('platform 안에서 상대 경로로 받아도 순수하지 않다: %s', (text) => {
    expect(judge(text, 'platform/observability/metrics/label.policy.ts')).toHaveLength(1);
  });

  it.each([
    ["import type { Prisma } from '@repo/database/client';\ntype A = Prisma.InputJsonValue;"],
    ["import { type Prisma } from '@repo/database/client';\ntype A = Prisma.UserWhereInput;"],
    ["import { UserRole } from '@repo/database/enums';"],
    ["import type { find } from '../thing/reads.js';"],
    ["import { thingWhere } from '../thing/reads.js';"],
    ["import { size } from '../thing/repository.js';"],
    ["import type { ThingRow } from '../thing/client.js';"],
    ["import type { Found } from '../thing/client.js';"],
    ["import type { ThingRow } from '../thing/client-index.js';"],
    ["import { taken } from '../errors.js';"],
    ["import { other } from './other.policy.js';"],
  ])('순수하다: %s', (text) => {
    expect(judge(text)).toEqual([]);
  });
});
