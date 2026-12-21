import { z } from 'zod';

// Record list filter for the one line outside seasons of the record summary (records.ts). A season is picked with
// seasonId instead, so the two filters are never sent together.
export const recordSeasonScopeSchema = z.enum(['OUTSIDE_SEASON']);

export function refuseSeasonIdWithSeasonScope(
  query: { seasonId?: string | undefined; seasonScope?: string | undefined },
  ctx: z.RefinementCtx,
) {
  if (query.seasonId !== undefined && query.seasonScope !== undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['seasonScope'],
      message: 'seasonScope cannot be sent with seasonId',
    });
  }
}
