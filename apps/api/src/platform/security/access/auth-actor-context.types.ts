import type { Campus, Gender, UserAccountKind, UserAccountStatus } from '@repo/database/enums';
import type { AuthCapability } from './auth-capability.js';

export interface AuthenticatedUserContext {
  id: string;
  sessionId?: string;
  gender: Gender;
  campus: Campus;
  actorType?: 'USER';
  actorId?: string;
  capabilities?: readonly AuthCapability[];
  accountKind?: UserAccountKind;
  /** Set while the account is suspended or banned: the guard keeps the actor to the routes marked for it (AU-R164). */
  restriction?: Exclude<UserAccountStatus, 'ACTIVE'>;
}

export interface ResolvedAuthActorContext extends AuthenticatedUserContext {
  sessionId: string;
  actorType: 'USER';
  actorId: string;
  capabilities: readonly AuthCapability[];
  /** Member or synthetic account (D-ADB10); the guard keeps a synthetic actor to the routes marked for it. */
  accountKind: UserAccountKind;
  /** The member owes reconsent; the guard lets only reconsent-allowed routes through (AU-R156). */
  reconsentRequired: boolean;
  /** Set while the access token of the latest renewal was not used yet; the guard stores its first use (AU-R85). */
  renewalUnconfirmed?: true;
}

export interface AuthenticatedRequest {
  headers: { authorization?: string };
  authUser?: ResolvedAuthActorContext;
}
