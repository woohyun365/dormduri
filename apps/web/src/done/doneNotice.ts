import { onMemoryDropped } from '@/auth/pageMemory';

// What the member just finished, for the one notice of the root layout (./DoneWatch.tsx). A controller says it at the
// moment the service answered, so an address opened or read again says nothing. The next one takes the place of the last,
// and it goes with the login it was said in: it may hold a name.

export type Done = { readonly id: number; readonly words: string; readonly spoken: string };

let last: Done | null = null;
let count = 0;
const listeners = new Set<() => void>();

function put(next: Done | null): void {
  if (last === next) return;
  last = next;
  listeners.forEach((listener) => listener());
}

/**
 * Says that it is done ('닉네임을 바꿨어요'). What the member has to know next stands on the page; given as `next`, a screen
 * reader hears it with the words.
 */
export function sayDone(words: string, next?: string | null): void {
  count += 1;
  put({ id: count, words, spoken: next ? `${words}. ${next}` : words });
}

/** Ends the notice of `id`; one that took its place stays. */
export function endDone(id: number): void {
  if (last?.id === id) put(null);
}

export const lastDone = (): Done | null => last;
export function onDone(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

onMemoryDropped(() => put(null));
