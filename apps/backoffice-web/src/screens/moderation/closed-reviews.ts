/**
 * The nickname reviews this tab closed, or could not close because they had changed. The member's page does that without
 * reading the list, so the browser's back could bring back a list that still offers them. It holds ids only, and a reload empties it.
 */
const closedIds = new Set<string>();

export function noteReviewClosed(itemId: string): void {
  closedIds.add(itemId);
}

/** True once for a review closed here: the list that asks reads itself again, which drops every page the browser kept. */
export function takeClosedReview(openIds: readonly string[]): boolean {
  return openIds.filter((id) => closedIds.delete(id)).length > 0;
}
