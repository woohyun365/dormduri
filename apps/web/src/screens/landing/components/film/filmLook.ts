import type { RoomHabitId } from '../../model/roomHabits';

// What the scroll makes of the page: pure numbers, so they can be checked without a browser.

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

/** 0 before `from`, 1 after `to`, eased in between. */
export function smooth(from: number, to: number, value: number) {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
}

/** The state of a living picture. Every value is 0 to 1; the scene eases from one state to the next. */
export interface SceneLook {
  /** How far the view has gone into the window. */
  zoom: number;
  /** The open night sky in place of the room. */
  sky: number;
  lampLeft: number;
  lampRight: number;
  /** Sound rings around the headphones. */
  sound: number;
  /** The shade behind centered copy; 1 is the first screen's. */
  scrim: number;
  /** The whole picture darker, behind windows and cards. */
  dim: number;
  /** A cloud over the moon, which would else shine through words that pass it. */
  cloud: number;
  /** Morning outside the window. */
  dawn: number;
  /** Light of a screen on the right bear. */
  screen: number;
  /** Snow outside, and the right bear shivers. */
  snow: number;
  /** Morning light growing from the left (the closing picture). */
  rise: number;
  eyesLeft: number;
  eyesRight: number;
}

export const restingLook: SceneLook = {
  zoom: 0,
  sky: 0,
  lampLeft: 1,
  lampRight: 1,
  sound: 0,
  scrim: 1,
  dim: 0,
  cloud: 0,
  dawn: 0,
  screen: 0,
  snow: 0,
  rise: 0,
  eyesLeft: 0,
  eyesRight: 0,
};

/** What each habit does to the room: 나 on the left, 상대 on the right (eyes 1 is asleep). */
export const roomLooks: Record<RoomHabitId, Partial<SceneLook>> = {
  bedtime: { lampLeft: 0, eyesLeft: 1 },
  wakeTime: { lampLeft: 0.4, lampRight: 0, dawn: 1, eyesRight: 1, scrim: 0.3 },
  sound: { sound: 1 },
  screen: { lampLeft: 0, lampRight: 0, eyesLeft: 1, screen: 1 },
  temperature: { snow: 1 },
};

export interface NightProgress {
  /** Words move over the picture: neither the first screen nor the room stands in its place. */
  passing: number;
  /** 무엇이 다른가요 crossing the screen, 0 to 1. */
  before: number;
  /** The cards: how far they have crossed, or how far their pinned stage has run. */
  items: number;
  itemsPinned: boolean;
  /** The room is what the screen shows. */
  room: RoomHabitId | null;
  /** The steps have entered the screen. */
  stepsSeen: boolean;
  /** How far the steps have run; null when their stage does not pin (they enter as sections). */
  steps: number | null;
  /** How far the steps' section has crossed the screen. */
  stepsEnter: number;
}

/** The night picture for a place on the page. */
export function nightLook(at: NightProgress): SceneLook {
  // Dark by the time the first words are up: they come in over the lamplit floor and the bears.
  const before = smooth(0, 0.05, at.before) * (1 - smooth(0.8, 0.97, at.before));
  const items = at.itemsPinned
    ? smooth(0, 0.05, at.items) * (1 - smooth(0.93, 1, at.items))
    : smooth(0.05, 0.2, at.items) * (1 - smooth(0.85, 1, at.items));
  const steps = at.stepsSeen ? at.steps : 0;
  const room = at.room && { scrim: 0.55, ...roomLooks[at.room] };
  return {
    ...restingLook,
    ...room,
    // The room is lit while it stands; as it leaves, its words cross the window and need their shade.
    scrim: room ? room.scrim + (1 - room.scrim) * at.passing : 1 + before * 0.2,
    dim: before * 0.62 + items * 0.4,
    cloud: at.stepsSeen ? 0 : at.passing,
    zoom: steps === null ? 0 : smooth(0, 0.13, steps),
    sky: steps === null ? smooth(0, 0.12, at.stepsEnter) : smooth(0.06, 0.13, steps),
  };
}

export interface StepLook {
  /** The step's words. */
  say: number;
  /** Its phones coming in, and leaving. */
  in: number;
  out: number;
  /** How far the phones have turned toward the reader. */
  turn: number;
}

const stepsStart = 0.12;
const stepsLength = 0.86;

/** One of the three steps while their stage is pinned, `progress` 0 to 1 over the whole stage. */
export function stepLook(progress: number, index: number, count = 3): StepLook {
  const place = clamp((progress - stepsStart) / stepsLength) * count - index;
  const first = index === 0;
  const last = index === count - 1;
  return {
    say:
      smooth(0.02, 0.07, progress) *
      (first ? 1 : smooth(-0.1, 0.08, place)) *
      (last ? 1 : 1 - smooth(0.84, 0.96, place)),
    in: first ? smooth(0.03, 0.1, progress) : smooth(-0.14, 0.12, place),
    out: last ? 0 : smooth(0.86, 1.06, place),
    turn: clamp(place),
  };
}

/** Where on the pinned stage a step stands still, for a link that goes to it. */
export const stepRest = (index: number, count = 3) =>
  stepsStart + (stepsLength * (index + 0.45)) / count;
