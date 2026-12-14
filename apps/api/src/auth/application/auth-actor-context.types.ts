import type { Campus, Gender, UserAccountKind } from '@repo/database/enums';
import type { AuthCapability } from '../access/auth-capability.js';

export interface AuthenticatedUserContext {
  id: string;
  sessionId?: string;
  gender: Gender;
  campus: Campus;
  actorType?: 'USER';
  actorId?: string;
  capabilities?: readonly AuthCapability[];
  accountKind?: UserAccountKind;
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
}

export interface AuthenticatedRequest {
  headers: { authorization?: string };
  authUser?: ResolvedAuthActorContext;
}
