import { memoryLogin } from '../pageMemory';

// The session check of the page on the screen (../hooks/useAuthSession.ts) while it runs. A page opened again shows its last
// values before that check answers, so the member can press what acts on them. A call of theirs waits here: it goes out only
// when the check did not find another member or an ended login.
const running = new Set<Promise<void>>();

/** Says that the page's check runs, until the answer is called. */
export function beginPageCheck(): () => void {
  // Not Promise.withResolvers: the browsers Next supports start before it (Safari 16.4, Chrome 111).
  let answer = () => {};
  const check = new Promise<void>((resolve) => {
    answer = resolve;
  });
  running.add(check);
  return () => {
    running.delete(check);
    answer();
  };
}

/** Whether a call may go out: at once while no check runs, else once it answered and the page's values were not dropped. */
export function pageChecked(): true | Promise<boolean> {
  return running.size === 0 || afterChecks();
}

async function afterChecks(): Promise<boolean> {
  const login = memoryLogin();
  while (running.size > 0) await Promise.all(running);
  return memoryLogin() === login;
}
