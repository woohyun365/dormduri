'use client';

import { useEffect, useRef, useState } from 'react';
import { landingCopy, luckStatement, roomCopy } from '../../model/landingCopy';
import { roomHabits, type RoomHabitId } from '../../model/roomHabits';
import { clamp } from '../film/filmLook';
import { PauseToggle, useFilmWatch, useLandingMotion } from '../film/LandingMotion';
import { pointInBox, sceneLayouts } from '../film/sceneLayouts';
import { wideNightMedia } from '../sceneArt';
import { RoomPicture } from '../ScenePicture';
import { container, targetSection } from '../sectionStyles';
import { usePrefersReducedMotion } from '../useReducedMotion';

const eachHabit = 4200;
// The answers hang this far over the middle of a head, in the night picture's own pixels.
const overHead = { wide: 128, tall: 150 };
// An answer stops this far from the side of the screen, and its tail this far from its own corner.
const sideGap = 10;
const cornerGap = 22;
// Below the header, on a low screen that puts the heads near its top.
const highestAnswer = 148;

const answerWidth = 'max-w-40 md:max-w-60';

// The room of the first screen, to press: five habits, and with each the lamps, the eyes, the window and
// the sound of the two bears change with the two answers over their heads (film/filmLook.ts, roomLooks).
// 나 is the bear on the left. It shows the habits in turn until the visitor picks one; the page's pause
// stops that too. The room behind is the page's canvas, or without it the still picture, and there the
// words alone change. The picked answers are spoken; the ones that come by themselves are not.
export function RoomSection() {
  const { film, paused } = useLandingMotion();
  const reduced = usePrefersReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(false);
  const [inRoom, setInRoom] = useState(false);
  // Under the focus a button keeps the state a screen reader has said, as the hero question does.
  const [resting, setResting] = useState(false);
  const mineRef = useRef<HTMLParagraphElement>(null);
  const theirsRef = useRef<HTMLParagraphElement>(null);
  const habit = roomHabits[index]!;

  const show = (next: number) => {
    setIndex(next);
    film.setRoom(roomHabits[next]!.id as RoomHabitId);
  };

  useFilmWatch((view) => setInRoom(view.inRoom));

  const turning = inRoom && !picked && !resting && !paused && !reduced;
  useEffect(() => {
    if (!turning) return;
    const timer = window.setTimeout(() => {
      const next = (index + 1) % roomHabits.length;
      setIndex(next);
      film.setRoom(roomHabits[next]!.id);
    }, eachHabit);
    return () => window.clearTimeout(timer);
  }, [turning, index, film]);

  // Over each head, wherever the picture puts it at this screen size, and inside the screen: an answer too
  // wide for its place moves in, and its tail stays toward the head. Set on the elements before the
  // paint, as an answer's width changes with every habit.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const wide = window.matchMedia(wideNightMedia);
    const place = () => {
      const box = { width: stage.clientWidth, height: stage.clientHeight };
      const cut = wide.matches ? 'wide' : 'tall';
      const layout = sceneLayouts.night[cut];
      const lift = overHead[cut] * layout.unit;
      for (const [answer, [x, y]] of [
        [mineRef.current, layout.headLeft],
        [theirsRef.current, layout.headRight],
      ] as const) {
        if (!answer) continue;
        const at = pointInBox(layout, box, [x, y - lift]);
        const half = answer.offsetWidth / 2;
        const left = clamp(at.x, half + sideGap, box.width - half - sideGap);
        answer.style.left = `${left}px`;
        answer.style.top = `${Math.max(highestAnswer, at.y)}px`;
        answer.style.setProperty(
          '--film-tail',
          `${clamp(at.x - left, cornerGap - half, half - cornerGap)}px`,
        );
      }
    };
    place();
    const observer = new ResizeObserver(place);
    for (const element of [stage, mineRef.current, theirsRef.current]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, []);

  return (
    <section
      data-film="room"
      aria-labelledby="tabs-statement-1"
      className={`relative pinned:film-track-170 ${targetSection}`}
    >
      <div
        ref={stageRef}
        data-film-stage=""
        className="relative isolate flex min-h-svh flex-col overflow-hidden focus-on-media pinned:sticky pinned:top-0 pinned:h-svh"
      >
        <RoomPicture />
        <div
          className={`${container} flex flex-1 flex-col items-center gap-6 pt-24 pb-10 text-center md:pinned:pb-20 film-room-words`}
        >
          {/* A low screen has no room beside the window, so the words bring their own shade. */}
          <div className="flex flex-col items-center gap-3 rounded-sheet bg-media-scrim/80 px-5 py-4 md:pinned:absolute md:pinned:top-7/15 pinned:bg-transparent pinned:p-0">
            <p className="text-body-sm text-fg-muted break-keep">{luckStatement.lead}</p>
            <h2
              id="tabs-statement-1"
              className="text-display-3 font-bold break-keep text-lift md:text-display-1"
            >
              <span className="block text-balance">{luckStatement.before}</span>
              <span className="block text-balance">
                {' '}
                <span className="text-fg-brand text-glow">{luckStatement.keyword}</span>
                {luckStatement.after}
              </span>
            </h2>
          </div>
          <div
            role="group"
            aria-label={landingCopy.exampleTag}
            className="flex justify-center gap-3 pinned:contents"
          >
            {(['mine', 'theirs'] as const).map((side) => (
              <p
                key={side}
                ref={side === 'mine' ? mineRef : theirsRef}
                className={`${answerWidth} flex w-max flex-col items-center gap-0.5 rounded-sheet border border-stroke-neutral bg-layer-default px-4 py-2 text-center depth-card pinned:absolute pinned:-translate-x-1/2 pinned:-translate-y-full ${
                  side === 'mine' ? 'pinned:left-1/4' : 'pinned:left-3/4'
                } pinned:top-1/3`}
              >
                <span className="text-label font-bold text-fg-brand">{roomCopy[side]}</span>{' '}
                <span
                  key={habit.id}
                  className="text-body-sm font-bold break-keep text-balance film-answer"
                >
                  {habit[side]}
                </span>
                {/* The tail toward the head. */}
                <span
                  aria-hidden="true"
                  className="absolute -bottom-1.5 hidden size-2.5 -translate-x-1/2 rotate-45 film-answer-tail border-r border-b border-stroke-neutral bg-layer-default pinned:block"
                />
              </p>
            ))}
          </div>
          {/* Said whole, with whose answer it is; there from the start, so that the first pick is said too. */}
          <p role="status" className="sr-only">
            {picked ? `${roomCopy.mine} ${habit.mine} ${roomCopy.theirs} ${habit.theirs}` : ''}
          </p>
          <div className="mt-auto flex max-w-full flex-wrap items-center justify-center gap-2">
            <div
              role="group"
              aria-label={roomCopy.pickLabel}
              className="flex max-w-88 flex-wrap justify-center gap-1 rounded-sheet border border-stroke-subtle bg-layer-default/90 p-1.5 sm:max-w-none sm:rounded-full"
            >
              {roomHabits.map((entry, place) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={place === index}
                  onFocus={() => setResting(true)}
                  onBlur={() => setResting(false)}
                  onClick={() => {
                    setPicked(true);
                    show(place);
                  }}
                  className="min-h-target-primary cursor-pointer rounded-full px-4 text-body-sm font-bold whitespace-nowrap text-fg-muted transition-colors hover:text-fg-neutral focus-visible:focus-ring aria-pressed:bg-fg-neutral aria-pressed:text-layer-basement"
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <PauseToggle />
          </div>
        </div>
      </div>
    </section>
  );
}
