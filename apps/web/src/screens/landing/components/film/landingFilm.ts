import type { RoomHabitId } from '../../model/roomHabits';
import { heroNight } from '../sceneArt';
import { clamp, nightLook, restingLook, smooth, stepLook } from './filmLook';
import type { LivingScene } from './livingScene';

// The landing as one night: a fixed canvas behind the page is the first screen's picture alive, and the
// scroll dims it behind the windows, shows the room, goes out through the window into the night sky and
// ends in the morning of the closing picture. This is the one scroll listener behind all of it. It
// measures the parts (data-film) once a frame, only on a scroll or a resize, and hands the numbers to
// the styles (utilities.css, film-*), to the sections that watch, and to the scenes.
//
// The page stands without it: until the first living frame is on the canvas (data-living on the root)
// every section keeps its own background and the first screen its image, and so it stays without WebGL.

export type FilmPart = 'hero' | 'before' | 'room' | 'items' | 'steps' | 'notices' | 'closing';

export interface FilmView {
  /** Reduced motion: nothing may move with the scroll. */
  still: boolean;
  /** 0 as the part's top reaches the screen's bottom edge, 1 as its bottom leaves the top. */
  enter(part: FilmPart): number;
  /** 0 to 1 while the part's stage holds the screen; null when it does not pin. */
  run(part: FilmPart): number | null;
  /** The room is what the screen shows. */
  inRoom: boolean;
}

export interface LandingFilm {
  /** `still` is the visitor's reduced motion setting; a change of it takes a new attach. */
  attach(root: HTMLElement, still: boolean): () => void;
  /** Called on every scrolled frame, never before the visitor scrolls. */
  watch(watcher: (view: FilmView) => void): () => void;
  setRoom(habit: RoomHabitId): void;
  setPaused(paused: boolean): void;
}

/** The stage of a part that holds the screen while the part scrolls under it. */
export const stageOf = (part: Element) => part.querySelector<HTMLElement>('[data-film-stage]');

const isPinned = (stage: HTMLElement) => getComputedStyle(stage).position === 'sticky';

/** Goes to a place on a pinned stage, 0 to 1 of its run; false when the stage does not pin. */
export function scrollToRun(part: Element, run: number, behavior: ScrollBehavior) {
  const stage = stageOf(part);
  if (!stage || !isPinned(stage)) return false;
  const top = part.getBoundingClientRect().top + window.scrollY;
  window.scrollTo({ top: top + run * (part.clientHeight - stage.clientHeight), behavior });
  return true;
}

const savesData = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

// After the page's own loading, when the browser has a moment: the first screen's image and text never
// wait for the scene.
function whenQuiet(run: () => void) {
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

/** How long, in ms, a stage stays open against a scroll that was under way when the focus came. */
const focusSettles = 500;

export function createLandingFilm(): LandingFilm {
  const watchers = new Set<(view: FilmView) => void>();
  let habit: RoomHabitId = 'bedtime';
  let paused = false;
  let night: LivingScene | null = null;
  let dawn: LivingScene | null = null;
  let refresh = () => {};

  function attach(root: HTMLElement, still: boolean) {
    const parts = new Map<FilmPart, HTMLElement>();
    for (const element of root.querySelectorAll<HTMLElement>('[data-film]')) {
      parts.set(element.dataset.film as FilmPart, element);
    }
    const steps = [...root.querySelectorAll<HTMLElement>('[data-film-step]')];
    const cards = parts.get('items')?.querySelector<HTMLElement>('[data-film-fit]') ?? null;
    const header = root.querySelector('header');
    const heroTitle = parts.get('hero')?.querySelector('h1');
    let request = 0;
    let scrolled = false;
    let ended = false;

    const height = () => document.documentElement.clientHeight || window.innerHeight;
    const top = (part: FilmPart) => parts.get(part)?.getBoundingClientRect().top;
    const enter = (part: FilmPart) => {
      const box = parts.get(part)?.getBoundingClientRect();
      return box ? clamp((height() - box.top) / (height() + box.height)) : 0;
    };
    const run = (part: FilmPart) => {
      const element = parts.get(part);
      const stage = element && stageOf(element);
      if (!stage || !isPinned(stage)) return null;
      const length = element.clientHeight - stage.clientHeight;
      return length > 0 ? clamp(-element.getBoundingClientRect().top / length) : null;
    };

    // The words of the room come as it fills the screen and go as it leaves.
    const roomShown = () => {
      const box = parts.get('room')?.getBoundingClientRect();
      if (!box) return 0;
      return smooth(0.45, 0.1, box.top / height()) * smooth(0.55, 0.95, box.bottom / height());
    };

    function measure() {
      request = 0;
      const screen = height();
      const room = parts.get('room')?.getBoundingClientRect();
      const inRoom = !!room && room.top < screen * 0.5 && room.bottom > screen * 0.75;
      const view: FilmView = { still, enter, run, inRoom };
      const itemsRun = run('items');
      const stepsRun = run('steps');
      // Until the first words come up to the header: from there on it needs its own background.
      const titleTop = heroTitle?.getBoundingClientRect().top ?? 0;
      root.toggleAttribute('data-at-top', titleTop > (header?.offsetHeight ?? 0) + 16);

      if (room) root.style.setProperty('--film-room', roomShown().toFixed(3));
      if (itemsRun !== null) {
        root.style.setProperty('--film-cards', smooth(0, 0.32, itemsRun).toFixed(3));
        root.style.setProperty('--film-cards-seen', smooth(0, 0.12, itemsRun).toFixed(3));
      }
      steps.forEach((step, index) => {
        if (stepsRun === null) return;
        const look = stepLook(stepsRun, index, steps.length);
        step.style.setProperty('--film-say', look.say.toFixed(3));
        step.style.setProperty('--film-in', look.in.toFixed(3));
        step.style.setProperty('--film-out', look.out.toFixed(3));
        step.style.setProperty('--film-turn', look.turn.toFixed(3));
      });
      if (scrolled) for (const watcher of watchers) watcher(view);

      if (night) {
        const stepsTop = top('steps') ?? Infinity;
        const firstScreen = smooth(0.06, 0.01, -(top('hero') ?? -Infinity) / screen);
        const roomStands = room
          ? smooth(0.1, 0, room.top / screen) * smooth(0.9, 1, room.bottom / screen)
          : 0;
        const look = nightLook({
          passing: 1 - Math.max(firstScreen, roomStands),
          before: enter('before'),
          items: itemsRun ?? enter('items'),
          itemsPinned: itemsRun !== null,
          room: inRoom ? habit : null,
          stepsSeen: stepsTop < screen,
          steps: stepsRun,
          stepsEnter: enter('steps'),
        });
        // Only for a visitor who goes on: the first screen does with the image it has.
        if (scrolled && !savesData()) night.sharpen();
        night.setBox(boxHeight());
        night.setLook(look, look.zoom > 0 && look.zoom < 1 ? 0.16 : 0.07);
        // Past the notices only the resting sky shows, around the questions: it settles there and stands.
        night.setPaused(paused || (top('notices') ?? Infinity) <= 0);
        night.setVisible((top('closing') ?? Infinity) > 0);
      }
      if (dawn) {
        const at = enter('closing');
        dawn.setVisible(at > 0 && at < 1);
        dawn.setLook({
          ...restingLook,
          scrim: 0,
          dim: 0.42 * (1 - smooth(0.12, 0.5, at)),
          rise: smooth(0.18, 0.6, at),
        });
      }
    }

    // On the first screen the picture stands where the image stood; in the room it fills the stage,
    // where the answers hang over the bears' heads.
    function boxHeight() {
      const hero = parts.get('hero');
      const roomPart = parts.get('room');
      const stage = roomPart && stageOf(roomPart);
      if (!hero || !stage) return hero?.clientHeight ?? height();
      return (hero.getBoundingClientRect().bottom > 0 ? hero : stage).clientHeight;
    }

    // The cards stand in one piece on a pinned stage lower than they are.
    function fit() {
      if (!cards) return;
      const stage = cards.closest<HTMLElement>('[data-film-stage]');
      const pinned = !!stage && isPinned(stage);
      const room = pinned ? stage.clientHeight - 88 : cards.offsetHeight;
      cards.style.setProperty('--film-fit', Math.min(1, room / cards.offsetHeight).toFixed(3));
    }

    refresh = () => {
      request ||= requestAnimationFrame(measure);
    };
    const onScroll = () => {
      scrolled = true;
      refresh();
      if (reached && performance.now() - reached.at < focusSettles) open(reached.control);
    };
    const onResize = () => {
      fit();
      refresh();
    };
    // A control on a stage that the scroll has not opened yet, or has closed again: open it, so the focus
    // is seen. Focus on the section itself comes from a link that goes to its own place on the stage.
    const open = (target: Element) => {
      const part = target.closest<HTMLElement>('[data-film]');
      if (!part || target === part || target !== document.activeElement) return;
      if (part.dataset.film === 'items') {
        const at = run('items');
        if (at !== null && (at < 0.35 || at > 0.94)) scrollToRun(part, 0.6, 'instant');
      } else if (part.dataset.film === 'room') {
        // Not for a press: what the pointer reaches is already seen.
        if (target.matches(':focus-visible') && roomShown() < 1) scrollToRun(part, 0.4, 'instant');
      }
    };
    // The page scrolls smoothly, and Chromium adds what is left of a scroll under way to the place set
    // here: a quick Tab would end past the stage, so for a moment the place is kept.
    let reached: { control: Element; at: number } | null = null;
    const onFocus = (event: FocusEvent) => {
      reached = { control: event.target as Element, at: performance.now() };
      open(reached.control);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    root.addEventListener('focusin', onFocus);
    fit();
    measure();

    async function startScenes() {
      const { startLivingScene } = await import('./livingScene');
      if (ended) return;
      const find = (scene: string) => ({
        canvas: root.querySelector<HTMLCanvasElement>(`canvas[data-scene="${scene}"]`),
        picture: root.querySelector<HTMLImageElement>(`[data-scene-picture="${scene}"] img`),
      });
      const sky = find('night');
      if (sky.canvas && sky.picture) {
        night = startLivingScene({
          canvas: sky.canvas,
          picture: sky.picture,
          originals: { wide: heroNight.wide.src, tall: heroNight.tall.src },
          scene: 'night',
          still,
          paused,
          look: restingLook,
          box: boxHeight(),
          onReady: () => root.setAttribute('data-living', ''),
          onLost: () => {
            night = null;
            root.removeAttribute('data-living');
          },
        });
      }
      const morning = find('dawn');
      if (morning.canvas && morning.picture) {
        const { canvas, picture } = morning;
        const section = parts.get('closing');
        dawn = startLivingScene({
          canvas,
          picture,
          scene: 'dawn',
          still,
          paused,
          look: { ...restingLook, scrim: 0, dim: 0.42 },
          box: section?.clientHeight ?? canvas.clientHeight,
          onReady: () => canvas.setAttribute('data-drawn', ''),
          onLost: () => {
            dawn = null;
            canvas.removeAttribute('data-drawn');
          },
        });
      }
      measure();
    }
    // Nothing to start in a story of one section.
    const cancelStart = root.querySelector('canvas[data-scene]')
      ? // A failed download leaves the page as it stands.
        whenQuiet(() => void startScenes().catch(() => {}))
      : () => {};

    return () => {
      ended = true;
      cancelStart();
      cancelAnimationFrame(request);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      root.removeEventListener('focusin', onFocus);
      night?.destroy();
      dawn?.destroy();
      night = null;
      dawn = null;
      refresh = () => {};
      root.removeAttribute('data-living');
    };
  }

  return {
    attach,
    watch(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    setRoom(next) {
      habit = next;
      refresh();
    },
    setPaused(next) {
      paused = next;
      dawn?.setPaused(next);
      refresh();
    },
  };
}
