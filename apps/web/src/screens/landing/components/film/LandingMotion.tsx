'use client';

import { createContext, useContext, useEffect, useEffectEvent, type ReactNode } from 'react';
import { PauseButton } from '@/screens/ui/livingPicture';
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

// The typed questions, the living pictures and the room that shows the habits in turn have one stop. It stands beside
// the first two of them, in the hero and in the room, and both are the same switch.
export function PauseToggle({ children }: { children?: ReactNode }) {
  const { paused, setPaused } = useLandingMotion();
  return (
    <PauseButton paused={paused} onToggle={() => setPaused(!paused)}>
      {children}
    </PauseButton>
  );
}
