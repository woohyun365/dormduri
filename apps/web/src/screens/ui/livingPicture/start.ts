/** The visitor asked the browser to load less. */
export const savesData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

// After the page's own loading, when the browser has a moment: the first screen's image and text never
// wait for the scene.
export function whenQuiet(run: () => void) {
  let ended = false;
  const start = () => {
    const go = () => {
      if (!ended) run();
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 2000 });
    else setTimeout(go, 300);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    ended = true;
    window.removeEventListener('load', start);
  };
}

/** The drawing, in a file of its own: ask for it only once the page stands. */
export const loadLivingScene = () => import('./livingScene');
