export const NOTIFICATION_EVENT: string;
export const PONG: string;
export const SETTLE_MS: number;
export const CONNECT_TIMEOUT_MS: number;
export function joinFrame(ticket: string): string;
export function readFrame(
  data: unknown,
):
  | { readonly type: 'open' | 'ping' | 'joined' | 'refused' | 'closed' | 'other' }
  | { readonly type: 'event'; readonly name: string; readonly body: unknown };
export function arrivalDelay(event: unknown, seen: Set<string>, now: number): number | null;
export function afterLoss(loss: {
  readonly failures: number;
  readonly heldMs: number | null;
  readonly reason: string | null;
  readonly atLeastMs: number;
  readonly random: number;
}): { readonly waitMs: number; readonly failures: number; readonly gaveUp: boolean } | null;
