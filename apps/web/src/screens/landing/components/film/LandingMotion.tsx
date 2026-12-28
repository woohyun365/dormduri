'use client';

import { createContext, useContext, useEffect, useEffectEvent, type ReactNode } from 'react';
import { landingCopy } from '../../model/landingCopy';
import type { FilmView, LandingFilm } from './landingFilm';

interface LandingMotionValue {
  film: LandingFilm;
  /** The visitor has stopped everything that moves by itself. */
  paused: boolean;
  setPaused: (paused: boolean) => void;
}

const LandingMotionContext = createContext<LandingMotionValue | null>(null);

export const LandingMotionProvider = LandingMotionContext.Provider;

export function useLandingMotion() {
  const value = useContext(LandingMotionContext);
  if (!value) throw new Error('LandingFrame 안에서만 씁니다.');
  return value;
}

/** Runs on every scrolled frame with where the page stands. */
export function useFilmWatch(watcher: (view: FilmView) => void) {
  const { film } = useLandingMotion();
  const onView = useEffectEvent(watcher);
  useEffect(() => film.watch((view) => onView(view)), [film]);
}

// The one stop for what moves by itself (WCAG 2.2.2): the typed questions, the living pictures and the
// room that shows the habits in turn. It stands beside the first two of them, in the hero and in the
// room, and both are the same switch. An icon only. Under reduced motion nothing moves, so it is
// invisible but keeps its room, and the page lays out the same in both settings.
export function PauseToggle({ children }: { children?: ReactNode }) {
  const { paused, setPaused } = useLandingMotion();
  return (
    <button
      type="button"
      onClick={() => setPaused(!paused)}
      className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-stroke-subtle bg-layer-floating depth-card transition-colors hover:border-brand-solid hover:bg-brand-solid hover:text-fg-on-brand focus-visible:focus-ring motion-reduce:invisible"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current">
        {paused ? <path d="M4 2.5v11l9.5-5.5z" /> : <path d="M3.5 2h3v12h-3zM9.5 2h3v12h-3z" />}
      </svg>
      <span className="sr-only">
        {paused ? landingCopy.playLabel : landingCopy.pauseLabel}
        {children}
      </span>
    </button>
  );
}
