/**
 * The reply an operator was writing when the API refused it and the ticket is read again. A read that fails puts the error
 * screen in the ticket's place, and the reply comes back when the ticket does. It stays in this tab's memory only.
 */
let kept: { readonly ticketId: string; readonly body: string } | null = null;

export function keepReply(ticketId: string, body: string): void {
  kept = { ticketId, body };
}

export function keptReply(ticketId: string): string {
  return kept?.ticketId === ticketId ? kept.body : '';
}

export function dropKeptReply(): void {
  kept = null;
}
