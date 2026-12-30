export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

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
  /** The shade behind centered copy; 1 is the landing's first screen. */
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
  /** Morning light growing from the left. */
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
