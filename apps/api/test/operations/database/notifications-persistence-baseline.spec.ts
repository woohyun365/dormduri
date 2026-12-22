import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const schemaPath = join(process.cwd(), '../../packages/database/prisma/schema.prisma');

describe('notifications persistence baseline', () => {
  // Nothing wrote these two tables, so they were dropped with their retention rule DR-R20, whose id is
  // never reused (docs/policies/data-retention.md, change history of 2026-12-22, #1371).
  it('keeps no member-wide campaign or operator alert table', () => {
    const declared = [
      ...readFileSync(schemaPath, 'utf8').matchAll(/^(?:model|enum) (\w+) \{$/gmu),
    ].map((match) => match[1]!);

    expect(declared).toEqual(expect.arrayContaining(['UserNotification', 'NotificationKind']));
    expect(declared.filter((name) => /NotificationCampaign|OperatorAlert/u.test(name))).toEqual([]);
  });
});
