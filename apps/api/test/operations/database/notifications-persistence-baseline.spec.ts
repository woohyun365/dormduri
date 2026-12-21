import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const schemaPath = join(process.cwd(), '../../packages/database/prisma/schema.prisma');

describe('notifications persistence baseline', () => {
  it('keeps no member-wide campaign or operator alert table', () => {
    const declared = [
      ...readFileSync(schemaPath, 'utf8').matchAll(/^(?:model|enum) (\w+) \{$/gmu),
    ].map((match) => match[1]!);

    expect(declared).toEqual(expect.arrayContaining(['UserNotification', 'NotificationKind']));
    expect(declared.filter((name) => /NotificationCampaign|OperatorAlert/u.test(name))).toEqual([]);
  });
});
