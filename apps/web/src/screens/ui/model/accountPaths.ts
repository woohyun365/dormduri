// The account menu's pages. The account frame's menu and the arrival screen link all three; the reconsent screen
// links leaving the service, the one account page a member who owes reconsent may open (AU-R156).
export const accountPaths = {
  password: '/account/password',
  devices: '/account/devices',
  delete: '/account/delete',
} as const;

export type AccountPage = keyof typeof accountPaths;
