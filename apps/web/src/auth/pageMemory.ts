import type { BrowserSessionResolution } from '@repo/account-contract';

// What the pages of this tab read last, so a page opened again shows it from its first frame while the session is checked
// and the values are read anew (AU-R76, docs/architecture/decisions/fe.md fe.state.last-value-first). It lives in the
// memory of the document alone: never in a storage, never on the server, where nothing is ever put (only effects and
// answers write here).
//
// A member's values belong to the member the last check named. They are given for 15 minutes from that check, and dropped
// when the login changes in this tab or another one, when a check says it is someone else's, over, suspended or waiting for
// a reconsent, and when the service refuses a call for good. What everyone may read stays as long as the document.

/** What a page read keeps for the next time it is opened; every read says so (hooks/usePageRead.ts). */
export type Keep<T> =
  /** Nothing: what may not be shown before the session is checked and the value read. */
  | 'never'
  | {
      /** The same for every page that reads the same value. */
      readonly name: string;
      /** Everyone reads the same (the notices, the FAQ), so it is no member's. */
      readonly everyone?: true;
      /** A failed read takes it away: showing it as the state of now would be wrong. */
      readonly dropOnFailure?: true;
      /** A value only known not to be kept once it was read. */
      readonly unless?: (value: T) => boolean;
    };

/** Which login a value was read for: the same number until the values were dropped. */
export type MemoryLogin = number;

const KEPT_MS = 15 * 60_000;
const CHANNEL = 'dormduri-login';

let login: MemoryLogin = 0;
let member: { readonly id: string; readonly checkedAt: number } | null = null;
const own = new Map<string, unknown>();
const everyones = new Map<string, unknown>();
const listeners = new Set<() => void>();
const elsewhere = new Set<() => void>();
let channel: BroadcastChannel | null = null;

const checkedLately = () => member !== null && Date.now() - member.checkedAt < KEPT_MS;

export const memoryLogin = (): MemoryLogin => login;
/** The server and the first render of a document know no login. */
export const noMemoryLogin = (): MemoryLogin => 0;
export function onMemoryDropped(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Hears that another tab changed the login, while this one listens (`hearOtherTabs`). */
export function onLoginChangedElsewhere(listener: () => void): void {
  elsewhere.add(listener);
}

/** Begins to hear the other tabs. The page of a visitor needs it too: its check may answer for a login that is over. */
export function hearOtherTabs(): void {
  if (channel !== null || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = () => {
    startOver();
    elsewhere.forEach((listener) => listener());
  };
}

/** What was read last, or undefined when there is none to show. */
export function recall<T>(keep: Keep<T>): { readonly value: T } | undefined {
  if (keep === 'never') return undefined;
  const kept = keep.everyone ? everyones : own;
  if (!kept.has(keep.name) || (!keep.everyone && !checkedLately())) return undefined;
  // Only the reads of one name write it, and they read one thing.
  return { value: kept.get(keep.name) as T };
}

/** Keeps what was read for `asked`; a value read for a login that is over is not kept. */
export function remember<T>(keep: Keep<T>, value: T, asked: MemoryLogin): void {
  if (keep === 'never') return;
  if (keep.unless?.(value)) return forget(keep);
  if (keep.everyone) everyones.set(keep.name, value);
  else if (member !== null && asked === login) own.set(keep.name, value);
}

/** Puts what an action changed into what is kept, when there is any. */
export function amend<T>(keep: Keep<T>, next: (value: T) => T, asked: MemoryLogin): void {
  if (keep === 'never' || (!keep.everyone && asked !== login)) return;
  const kept = keep.everyone ? everyones : own;
  if (kept.has(keep.name)) remember(keep, next(kept.get(keep.name) as T), asked);
}

export function forget<T>(keep: Keep<T>): void {
  if (keep !== 'never') (keep.everyone ? everyones : own).delete(keep.name);
}

function startOver(): void {
  member = null;
  own.clear();
  login += 1;
  listeners.forEach((listener) => listener());
}

/** Drops the member's values. A page that still shows one of them hears it. */
export function dropMemory(): void {
  if (member !== null) startOver();
}

/** Drops the member's values here and in every other tab: this tab's login changes. */
export function changeLogin(): void {
  // Also when there are none: a read still on its way was asked with the login before.
  startOver();
  if (typeof BroadcastChannel === 'undefined') return;
  if (channel) return channel.postMessage('changed');
  const once = new BroadcastChannel(CHANNEL);
  once.postMessage('changed');
  once.close();
}

/** Takes a session check's answer; one that could not answer changes nothing. */
export function tellSession(session: BrowserSessionResolution): void {
  if (session.status === 'unavailable') return;
  if (session.status !== 'authenticated' || session.restriction || session.reconsentRequired) {
    return dropMemory();
  }
  const { id } = session.user;
  if (member !== null && member.id !== id) dropMemory();
  // What was read before a gap longer than it may be shown does not come back with the check that ends the gap.
  if (!checkedLately()) own.clear();
  member = { id, checkedAt: Date.now() };
  hearOtherTabs();
}

/** A new document, for a test. */
export function resetMemory(): void {
  startOver();
  everyones.clear();
  channel?.close();
  channel = null;
}
