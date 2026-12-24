import 'server-only';
import { z } from 'zod';
import type { PageCursor } from '@repo/shared/backoffice';

export { isUuid, isWordId } from '@/bff/path-ids';

/** Reads Next.js search params as flat strings for a shared query schema. */
export function flatSearchParams(
  params: Record<string, string | string[] | undefined>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  );
}

const cursorSchema = z.object({
  beforeTime: z.iso.datetime({ offset: true }),
  beforeId: z.uuid(),
});

/** Where the asked page of a list starts. A cursor the screens did not write, or half of one, opens the first page. */
export function pageCursorOf(params: Record<string, string>): PageCursor | Record<string, never> {
  const cursor = cursorSchema.safeParse(params);
  return cursor.success ? cursor.data : {};
}

export function toSearchParams(
  values: Record<string, string | number | boolean | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params;
}
