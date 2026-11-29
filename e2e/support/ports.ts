// The four servers of a run (README). The backoffice Web origin is the fixed one its passkeys are bound to
// (apps/backoffice-web README §6), and the backoffice ports are the backoffice e2e's: run one of the two at a time.
export const USER_WEB_URL = 'http://127.0.0.1:3000';
export const USER_API_PORT = 4000;
export const BACKOFFICE_WEB_URL = 'http://localhost:4300';
export const BACKOFFICE_API_PORT = 4311;

/** The first backoffice owner, whom the global setup issues the bootstrap code for. */
export const BACKOFFICE_OWNER = { email: 'owner@backoffice.test', displayName: 'Owner' } as const;
