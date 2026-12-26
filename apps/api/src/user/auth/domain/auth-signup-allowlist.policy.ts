import { isKnuAuthEmail, normalizeAuthEmail } from './auth-email-identity.policy.js';

/**
 * How the user API admits sign-up (authentication beta allowlist rule). `open` admits every school address;
 * `allowlist` admits only the addresses the operator put in the runtime secret during the beta, before the
 * release (R).
 */
export type SignupMode = 'open' | 'allowlist';

export interface SignupAdmissionSettings {
  signupMode: SignupMode;
  signupAllowlist: ReadonlySet<string>;
}

export function parseSignupMode(raw: string): SignupMode {
  const value = raw.trim();
  if (value === 'open' || value === 'allowlist') {
    return value;
  }
  throw new Error('AUTH_SIGNUP_MODE must be open or allowlist');
}

/**
 * The allowlist is a JSON array of school addresses, so an empty beta is `[]` and never a blank secret file. Errors
 * name the rule broken and never the value, which is an operator secret.
 */
export function parseSignupAllowlist(raw: string): ReadonlySet<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('AUTH_SIGNUP_ALLOWLIST is not JSON');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('AUTH_SIGNUP_ALLOWLIST is not a JSON array');
  }
  const addresses = new Set<string>();
  for (const entry of parsed) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw new Error('AUTH_SIGNUP_ALLOWLIST has an entry that is not an address');
    }
    const normalized = normalizeAuthEmail(entry);
    if (!isKnuAuthEmail(normalized)) {
      throw new Error('AUTH_SIGNUP_ALLOWLIST has an address outside the school domain');
    }
    addresses.add(normalized);
  }
  return addresses;
}

export function isSignupAdmitted(
  settings: SignupAdmissionSettings,
  emailNormalized: string,
): boolean {
  return settings.signupMode === 'open' || settings.signupAllowlist.has(emailNormalized);
}
