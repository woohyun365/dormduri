// The account menu's pages, which the settings hub lists too. The reconsent screen links leaving the service, the one
// account page a member who owes reconsent may open (AU-R156).
export const accountPaths = {
  password: '/account/password',
  recoveryEmail: '/settings/recovery-email',
  devices: '/account/devices',
  delete: '/account/delete',
} as const;

export type AccountPage = keyof typeof accountPaths;
