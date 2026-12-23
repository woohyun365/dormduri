import { servicePaths } from '../../ui/model/servicePaths';

// The settings hub and the pages it opens that are new with it. The account pages it links keep their addresses (Owner
// 2026-12-16: /account/password, /account/devices, /account/delete stay as they are).
export const settingsPaths = {
  hub: servicePaths.settings,
  recoveryEmail: '/settings/recovery-email',
  about: '/settings/about',
  licenses: '/settings/about/licenses',
} as const;

// The member's own hub and the profile pages it opens (Owner 2026-12-16): the bar's person icon is the one way in
// to the profile, so the profile pages live under the hub and not under the settings hub.
export const mePaths = {
  hub: servicePaths.me,
  profile: '/me/profile',
  college: '/me/profile/college',
  birthYear: '/me/profile/birth-year',
  nickname: '/me/nickname',
} as const;
