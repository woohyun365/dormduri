import { z } from 'zod';

/**
 * Keyset paging of the newest-first backoffice lists: the time and id of the last row of the previous page. Rows
 * written in one transaction share one time, so the id orders them, and a page asks for both or neither.
 */
export const pageCursorSchema = z.strictObject({
  beforeTime: z.iso.datetime({ offset: true }),
  beforeId: z.uuid(),
});
export const pageQueryShape = {
  beforeTime: pageCursorSchema.shape.beforeTime.optional(),
  beforeId: pageCursorSchema.shape.beforeId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};
export const cursorComplete = (query: { beforeTime?: string; beforeId?: string }) =>
  (query.beforeTime === undefined) === (query.beforeId === undefined);
export const cursorMessage = { message: 'beforeTime and beforeId go together' };
