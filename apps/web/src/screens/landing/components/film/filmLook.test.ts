import { describe, expect, it } from 'vitest';
import { roomHabits } from '../../model/roomHabits';
import {
  nightLook,
  restingLook,
  roomLooks,
  stepLook,
  stepRest,
  type NightProgress,
} from './filmLook';

const top: NightProgress = {
  passing: 0,
  before: 0,
  items: 0,
  itemsPinned: false,
  room: null,
  stepsSeen: false,
  steps: null,
  stepsEnter: 0,
};

describe('nightLook', () => {
  it('is the first screen as it stands before the visitor scrolls', () => {
    expect(nightLook(top)).toEqual(restingLook);
  });

  it('dims the room behind the windows and gives it back for the room', () => {
    expect(nightLook({ ...top, before: 0.5 }).dim).toBeGreaterThan(0.5);
    expect(nightLook({ ...top, before: 1, room: 'bedtime' }).dim).toBe(0);
  });

  it('puts a cloud over the moon while words pass it, and takes it off for the way out', () => {
    expect(nightLook({ ...top, passing: 1 }).cloud).toBe(1);
    expect(nightLook({ ...top, passing: 1, stepsSeen: true, steps: 0.05 }).cloud).toBe(0);
  });

  it('is dark behind the first words after the first screen from their start', () => {
    expect(nightLook({ ...top, passing: 1, before: 0.05 }).dim).toBeCloseTo(0.62);
  });

  it('is dark enough behind the cards for the line under them to be read over the lit bears', () => {
    expect(nightLook({ ...top, items: 0.5, itemsPinned: true }).dim).toBeCloseTo(0.48);
    expect(nightLook({ ...top, items: 0.5 }).dim).toBeCloseTo(0.62);
  });

  it('is that dark on a phone from where the words over the cards come in', () => {
    expect(nightLook({ ...top, items: 0.06 }).dim).toBeCloseTo(0.62);
  });

  it('gives the words of the room their shade back as the room leaves', () => {
    const standing = nightLook({ ...top, before: 1, room: 'wakeTime' });
    const leaving = nightLook({ ...top, before: 1, room: 'wakeTime', passing: 1 });
    expect(standing.scrim).toBeLessThan(0.5);
    expect(leaving).toEqual({ ...standing, cloud: 1, scrim: 1 });
  });

  it('changes the room for every habit, each in its own way', () => {
    const looks = roomHabits.map(({ id }) => nightLook({ ...top, before: 1, room: id }));
    for (const look of looks) expect(look).not.toEqual({ ...restingLook, scrim: look.scrim });
    expect(new Set(looks.map((look) => JSON.stringify(look))).size).toBe(roomHabits.length);
    expect(Object.keys(roomLooks)).toEqual(roomHabits.map(({ id }) => id));
  });

  it('goes out through the window into the sky and stays there', () => {
    const steps = (value: number) => nightLook({ ...top, stepsSeen: true, steps: value });
    expect(steps(0)).toMatchObject({ zoom: 0, sky: 0 });
    expect(steps(0.05).zoom).toBeGreaterThan(0);
    expect(steps(0.05).sky).toBe(0);
    for (const value of [0.13, 0.5, 1]) expect(steps(value)).toMatchObject({ zoom: 1, sky: 1 });
  });

  it('shows the sky without going into the window where the steps do not pin', () => {
    const look = nightLook({ ...top, stepsSeen: true, steps: null, stepsEnter: 0.5 });
    expect(look).toMatchObject({ zoom: 0, sky: 1 });
  });
});

describe('stepLook', () => {
  it('stands one step alone where a link stops', () => {
    for (const at of [0, 1, 2]) {
      const looks = [0, 1, 2].map((index) => stepLook(stepRest(at), index));
      expect(looks.map(({ place }) => place)).toEqual(
        [0, 1, 2].map((index) => (index < at ? 'behind' : index === at ? 'here' : 'ahead')),
      );
    }
  });

  it('keeps the last step to the end of the stage', () => {
    expect(stepLook(1, 2)).toMatchObject({ place: 'here' });
  });

  it('has one step here at most wherever the scroll stops, and none before the first comes in', () => {
    const here = (progress: number) =>
      [0, 1, 2].filter((index) => stepLook(progress, index).place === 'here');
    expect(here(0)).toEqual([]);
    const seen = Array.from({ length: 191 }, (_, stop) => here(0.05 + stop * 0.005));
    for (const steps of seen) expect(steps).toHaveLength(1);
    expect([...new Set(seen.flat())]).toEqual([0, 1, 2]);
  });

  it('turns the phones with the scroll while their step lasts', () => {
    expect(stepLook(stepRest(1), 1).turn).toBeCloseTo(0.45);
    expect(stepLook(stepRest(1) + 0.05, 1).turn).toBeGreaterThan(0.6);
  });
});
