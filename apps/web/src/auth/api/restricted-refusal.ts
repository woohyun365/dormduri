type Listener = () => void;

const listeners = new Set<Listener>();

// A signed-in call the service refused because the account is suspended or banned (AU-R164). The page on the screen may
// have checked its session before that, so its check listens here and runs again (../hooks/useAuthSession.ts).

/** Hears every such refusal until the answer is called. */
export function onRestrictedRefusal(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function tellRestrictedRefusal(): void {
  listeners.forEach((listener) => listener());
}
