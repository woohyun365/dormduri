import 'server-only';
import {
  signupFunnelResponseSchema,
  type SessionInfoResponse,
  type SignupFunnelResponse,
} from '@repo/shared/backoffice';
import type { SignupFunnels } from '@/screens/home/SignupFunnel';
import { readBackoffice, type PageRead } from './backoffice-read';
import { BackofficeUnavailableError, hasPermission } from './session';

const readDays = (days: 7 | 30): Promise<PageRead<SignupFunnelResponse>> =>
  readBackoffice(
    '/users/signup-funnel',
    signupFunnelResponseSchema,
    new URLSearchParams({ days: String(days) }),
  );

/**
 * The home's sign-up steps of the last 7 and 30 days, read as the operations summary is: only a session with
 * `admin:user:read` reads them, a refusal or a read the home cannot use leaves the card saying so, and an ended session
 * still goes to the login.
 */
export async function readSignupFunnels(session: SessionInfoResponse): Promise<SignupFunnels> {
  if (!hasPermission(session, 'admin:user:read')) return null;
  try {
    const [week, month] = await Promise.all([readDays(7), readDays(30)]);
    if (week.kind === 'forbidden' || month.kind === 'forbidden') return 'unavailable';
    return { week: week.data, month: month.data };
  } catch (error) {
    if (error instanceof BackofficeUnavailableError) return 'unavailable';
    throw error;
  }
}
