import { changeLogin } from '../pageMemory';

type Listener = () => void;

const listeners = new Set<Listener>();
let loginChanges = 0;
const waiting = new Set<Listener>();
const checks = new Set<Promise<unknown>>();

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
 * after it could undo that: asked with the login the request ends, it clears the cookies the request just set. So the
 * request waits for a check another call began (`checkingSession`), and none starts for a call refused meanwhile. Once it
 * is answered, refusals are heard again, its own included: a refused request changed no cookie. What the tabs kept of the
 * member goes either way, as an answer that got lost may have changed the login.
 */
export async function duringLoginChange<T>(request: () => Promise<T>): Promise<T> {
  loginChanges += 1;
  try {
    if (checks.size > 0) await Promise.allSettled(checks);
    return await request();
  } finally {
    loginChanges -= 1;
    changeLogin();
    if (loginChanges === 0) {
      waiting.forEach((go) => go());
      waiting.clear();
    }
  }
}

/** The end of the request that is changing the login cookies, to wait for; null while there is none. */
export function loginChange(): Promise<void> | null {
  if (loginChanges === 0) return null;
  return new Promise((go) => waiting.add(go));
}

/** Runs the session check behind a refused call, which a change of the login cookies then waits for. */
export async function checkingSession<T>(check: () => Promise<T>): Promise<T> {
  const running = check();
  checks.add(running);
  try {
    return await running;
  } finally {
    checks.delete(running);
  }
}
