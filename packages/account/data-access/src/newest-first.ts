/** Newest first; `truncated` says older rows of the period are left out. */
export interface NewestFirst<Row> {
  readonly items: readonly Row[];
  readonly truncated: boolean;
}

/** Rows were read one past the limit, so an extra row says older ones are left out. */
export function newestFirst<Row>(rows: readonly Row[], limit: number): NewestFirst<Row> {
  return { items: rows.slice(0, limit), truncated: rows.length > limit };
}
