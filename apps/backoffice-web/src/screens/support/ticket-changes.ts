/**
 * What this tab changed since the browser kept a page. The ticket screen draws a change from the API's answer and does
 * not read again (README §10), so the browser's back and forward could bring back a list or a ticket from before it.
 * It holds ids and times only, and a reload empties it.
 */
const changedAt = new Map<string, string>();
const answeredAt = new Map<string, string>();
let listIsOld = false;

export function noteTicketChange(ticketId: string, statusChangedAt: string): void {
  changedAt.set(ticketId, statusChangedAt);
  listIsOld = true;
}

/** An answer or a decision sent from this tab: the state it left holds nothing new to the operator. */
export function noteOwnTicketChange(ticketId: string, statusChangedAt: string): void {
  answeredAt.set(ticketId, statusChangedAt);
  noteTicketChange(ticketId, statusChangedAt);
}

/**
 * Whether the ticket held this, a state or a message of that time, when the operator last sent something from this tab.
 * The API refuses what is sent over a state the operator did not see, so all of it was seen.
 */
export function seenAtOwnTicketChange(ticketId: string, time: string): boolean {
  const last = answeredAt.get(ticketId);
  return last !== undefined && Date.parse(time) <= Date.parse(last);
}

/** Whether this tab changed the ticket after the state the page holds; both times are the database's. */
export function ticketIsOld(ticketId: string, statusChangedAt: string): boolean {
  const last = changedAt.get(ticketId);
  return last !== undefined && Date.parse(last) > Date.parse(statusChangedAt);
}

/** True once after a change: the list that asks reads itself again, which also drops every page the browser kept. */
export function takeListIsOld(): boolean {
  const old = listIsOld;
  listIsOld = false;
  return old;
}
