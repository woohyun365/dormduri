import { servicePaths } from '../../ui/model/servicePaths';

// The settings hub and the pages it opens that are new with it. The account pages it links are
// in accountPaths.
export const settingsPaths = {
  hub: servicePaths.settings,
  about: servicePaths.about,
} as const;

// The member's own hub and the profile pages it opens (Owner 2026-12-16): the bar's person icon is the one way in
// to the profile, so the profile pages live under the hub and not under the settings hub.
export const mePaths = {
  hub: servicePaths.me,
  profile: '/me/profile',
  campus: '/me/profile/campus',
  gender: '/me/profile/gender',
  college: '/me/profile/college',
  birthYear: '/me/profile/birth-year',
  nickname: '/me/nickname',
} as const;
