type Listener = () => void;

const listeners = new Set<Listener>();
let loginChanges = 0;

// A signed-in call the service refused because the account is suspended or banned (AU-R164). The page on the screen may
// have checked its session before that, so its check listens here and runs again (../hooks/useAuthSession.ts).

/** Hears every such refusal until the answer is called. */
export function onRestrictedRefusal(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Not told while a request that changes the login cookies is on its way (`duringLoginChange`). */
export function tellRestrictedRefusal(): void {
  if (loginChanges > 0) return;
  listeners.forEach((listener) => listener());
}

/**
 * Makes a request that sets or clears the login cookies (logout, password change, withdrawal). A session check answering
 * after it could undo that, so none starts for another call refused meanwhile. Once it is answered, refusals are heard
 * again, its own included: a refused request changed no cookie.
 */
export async function duringLoginChange<T>(request: () => Promise<T>): Promise<T> {
  loginChanges += 1;
  try {
    return await request();
  } finally {
    loginChanges -= 1;
  }
}
