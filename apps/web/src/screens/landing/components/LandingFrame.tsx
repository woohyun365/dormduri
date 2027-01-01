'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createLandingFilm } from './film/landingFilm';
import { LandingMotionProvider } from './film/LandingMotion';
import { usePrefersReducedMotion } from '@/screens/ui/livingPicture';
import { useSectionReveal } from './useSectionReveal';

// The landing's root: the dark palette context (the landing is drawn dark only and does not follow the
// OS color setting), the body font, the scroll entrance for the sections inside it and the film behind
// them (film/landingFilm.ts). Section stories render in it too; the page passes its full-height class.
// data-at-top (the header lies on the first screen's picture) starts on, so the first paint has it; the
// film takes it off and puts it back.
export function LandingFrame({
  className = '',
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [film] = useState(createLandingFilm);
  const [paused, setPaused] = useState(false);
  const reduced = usePrefersReducedMotion();
  useSectionReveal(rootRef);
  // Attached again when the visitor changes the setting with the page open: the picture stops at once.
  useEffect(
    () => (rootRef.current ? film.attach(rootRef.current, reduced) : undefined),
    [film, reduced],
  );
  useEffect(() => film.setPaused(paused), [film, paused]);
  return (
    <LandingMotionProvider value={{ film, paused, setPaused }}>
      <div
        ref={rootRef}
        data-palette="dark"
        data-at-top=""
        className={`phone-fit wrap-break-word relative isolate bg-layer-basement font-body text-fg-neutral ${className}`}
      >
        {children}
      </div>
    </LandingMotionProvider>
  );
}
