import { AdminRole } from '@repo/database/enums';
import { backofficePermissionSchema, type BackofficePermission } from '@repo/shared/backoffice';

/**
 * Fine-grained permissions are code constants; the database stores only which role an account
 * holds (README §4, operator-access.md OA-R9·OA-R11). Names follow `admin:<resource>:<action>`.
 */
export const BACKOFFICE_PERMISSIONS: readonly BackofficePermission[] =
  backofficePermissionSchema.options;

export type RestrictedPermission = Extract<BackofficePermission, `admin:restricted:${string}`>;

function isRestricted(permission: BackofficePermission): permission is RestrictedPermission {
  return permission.startsWith('admin:restricted:');
}

/**
 * Restricted permissions (RRPD retained vault read, export and hold, #236, OA-R11), the `admin:restricted:*` names of the
 * shared contract. They open retained personal data, so a bundle that holds them is the retention officer's alone.
 */
export const RESTRICTED_PERMISSIONS: readonly RestrictedPermission[] =
  backofficePermissionSchema.options.filter(isRestricted);

/** Notices and FAQs: backoffice-owned content without member personal data. */
const CONTENT_PERMISSIONS: readonly BackofficePermission[] = [
  'admin:notice:edit',
  'admin:notice:publish',
  'admin:faq:edit',
  'admin:faq:publish',
];

/**
 * Inquiries, reports, appeals and member operations; each opens member personal data, so their body routes write a
 * target-view audit. Member feedback is the one that names no member: counts per period.
 */
const SUPPORT_PERMISSIONS: readonly BackofficePermission[] = [
  'admin:operations:read',
  'admin:support:read',
  'admin:support:reply',
  'admin:report:read',
  'admin:report:decide',
  'admin:sanction:decide',
  'admin:appeal:decide',
  'admin:user:read',
  'admin:user:session-end',
  'admin:user:nickname-enforce',
  'admin:user:academic-grant',
  'admin:moderation:term-write',
  'admin:moderation:nickname-review',
  'admin:feedback:read',
];

/** Product metrics: totals that name no member, and the promotion links they are split by. Only the owner holds them. */
const PRODUCT_PERMISSIONS: readonly BackofficePermission[] = [
  'admin:metrics:read',
  'admin:promotion-link:write',
];

/**
 * What members wrote in a survey, read and deleted. It names no member unless the member did, so only the owner holds it
 * (OA-R9).
 */
const FEEDBACK_NOTE_PERMISSIONS: readonly BackofficePermission[] = ['admin:feedback:note-review'];

/**
 * Role bundles. The owner role also holds both legal permissions and every operation permission. The content role
 * holds no permission that opens member personal data (inquiries, reports, appeals, members, the operations summary). Only the
 * retention officer holds the restricted permissions; the owner decides its requests and never opens retained data (OA-R11).
 */
export const ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly BackofficePermission[]>> = {
  [AdminRole.OWNER]: [
    'admin:account:invite',
    'admin:account:deactivate',
    'admin:account:password-reset',
    'admin:access:request',
    'admin:access:approve',
    'admin:audit:read',
    'admin:audit:review',
    'admin:legal:edit',
    'admin:legal:approve',
    'admin:retention:approve',
    ...PRODUCT_PERMISSIONS,
    ...FEEDBACK_NOTE_PERMISSIONS,
    ...CONTENT_PERMISSIONS,
    ...SUPPORT_PERMISSIONS,
  ],
  [AdminRole.AUDITOR]: ['admin:audit:read'],
  [AdminRole.LEGAL_EDITOR]: ['admin:legal:edit'],
  [AdminRole.LEGAL_APPROVER]: ['admin:legal:approve'],
  [AdminRole.CONTENT_EDITOR]: CONTENT_PERMISSIONS,
  [AdminRole.SUPPORT_OPERATOR]: SUPPORT_PERMISSIONS,
  [AdminRole.RETENTION_OFFICER]: RESTRICTED_PERMISSIONS,
};

export function permissionsForRoles(
  roles: readonly AdminRole[],
): ReadonlySet<BackofficePermission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
}

function rolesHolding(permission: BackofficePermission): readonly AdminRole[] {
  return (Object.keys(ROLE_PERMISSIONS) as AdminRole[]).filter((role) =>
    ROLE_PERMISSIONS[role].includes(permission),
  );
}

/** Roles whose holders may decide a role grant or revoke request (OA-R9). */
export const ROLE_CHANGE_APPROVER_ROLES: readonly AdminRole[] =
  rolesHolding('admin:access:approve');

/** Roles whose holders may decide a legal publish or withdraw request. */
export const LEGAL_APPROVER_ROLES: readonly AdminRole[] = rolesHolding('admin:legal:approve');

/** Roles whose holders may decide a retained data request (OA-R11). */
export const RETENTION_APPROVER_ROLES: readonly AdminRole[] =
  rolesHolding('admin:retention:approve');
