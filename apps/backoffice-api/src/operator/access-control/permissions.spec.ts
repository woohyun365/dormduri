import { AdminRole } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import {
  BACKOFFICE_PERMISSIONS,
  permissionsForRoles,
  RESTRICTED_PERMISSIONS,
  LEGAL_APPROVER_ROLES,
  ROLE_CHANGE_APPROVER_ROLES,
  ROLE_PERMISSIONS,
} from './permissions.js';

describe('backoffice permissions', () => {
  it('gives the restricted RRPD permissions to the retention officer alone (#236, OA-R11)', () => {
    expect(RESTRICTED_PERMISSIONS).toEqual([
      'admin:restricted:retained-vault-read',
      'admin:restricted:retained-vault-export',
      'admin:restricted:retention-hold',
    ]);
    expect(
      BACKOFFICE_PERMISSIONS.filter((permission) => permission.startsWith('admin:restricted:')),
    ).toEqual(RESTRICTED_PERMISSIONS);
    expect([...permissionsForRoles(['RETENTION_OFFICER'])]).toEqual(RESTRICTED_PERMISSIONS);
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      if (role !== 'RETENTION_OFFICER') {
        for (const restricted of RESTRICTED_PERMISSIONS) {
          expect(permissions, role).not.toContain(restricted);
        }
      }
    }
  });

  it('lets only the owner role decide retained data requests, without opening the data (OA-R11)', () => {
    const holders = Object.entries(ROLE_PERMISSIONS)
      .filter(([, permissions]) => permissions.includes('admin:retention:approve'))
      .map(([role]) => role);
    expect(holders).toEqual(['OWNER']);
  });

  it('names every permission admin:<resource>:<action>', () => {
    for (const permission of [...BACKOFFICE_PERMISSIONS, ...RESTRICTED_PERMISSIONS]) {
      expect(permission).toMatch(/^admin:[a-z-]+:[a-z-]+$/u);
    }
  });

  it('defines a bundle for every database role', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(Object.values(AdminRole).sort());
  });

  it('computes permissions from roles and nothing else', () => {
    expect([...permissionsForRoles([])]).toEqual([]);
    expect([...permissionsForRoles(['AUDITOR'])]).toEqual(['admin:audit:read']);
    expect(permissionsForRoles(['OWNER', 'AUDITOR']).size).toBe(31);
  });

  it('gives the content role notices and FAQs and no permission that opens member personal data (D-BOF2)', () => {
    expect([...permissionsForRoles(['CONTENT_EDITOR'])]).toEqual([
      'admin:notice:edit',
      'admin:notice:publish',
      'admin:faq:edit',
      'admin:faq:publish',
    ]);
    const personalData = /^admin:(support|report|appeal|user|moderation):|^admin:operations:read$/u;
    expect(
      ROLE_PERMISSIONS.CONTENT_EDITOR.filter((permission) => personalData.test(permission)),
    ).toEqual([]);
  });

  it('gives the support role inquiries, reports, appeals, member operations and the operations summary, and no content edit', () => {
    expect([...permissionsForRoles(['SUPPORT_OPERATOR'])]).toEqual([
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
    ]);
    expect(
      ROLE_PERMISSIONS.SUPPORT_OPERATOR.filter((permission) =>
        /^admin:(notice|faq):/u.test(permission),
      ),
    ).toEqual([]);
  });

  it('opens member feedback to the owner and the case handling role only (OA-R9)', () => {
    const holders = Object.entries(ROLE_PERMISSIONS)
      .filter(([, permissions]) => permissions.includes('admin:feedback:read'))
      .map(([role]) => role);
    expect(holders).toEqual(['OWNER', 'SUPPORT_OPERATOR']);
  });

  it('gives the owner role every operation permission', () => {
    const owner = permissionsForRoles(['OWNER']);
    for (const permission of [
      ...ROLE_PERMISSIONS.CONTENT_EDITOR,
      ...ROLE_PERMISSIONS.SUPPORT_OPERATOR,
    ]) {
      expect(owner.has(permission), permission).toBe(true);
    }
  });

  it('gives roles only contract permissions and a restricted one only to the retention officer', () => {
    // The shared contract may name a permission before any bundle holds it (contract first), so this
    // checks the bundles against the contract and not the other way round.
    const contract: readonly string[] = BACKOFFICE_PERMISSIONS;
    const granted = Object.values(ROLE_PERMISSIONS).flat();
    expect(granted.filter((permission) => !contract.includes(permission))).toEqual([]);
    const restricted = (permissions: readonly string[]) =>
      permissions.filter((permission) => permission.startsWith('admin:restricted:'));
    const holders = Object.entries(ROLE_PERMISSIONS).filter(
      ([, permissions]) => restricted(permissions).length > 0,
    );
    expect(holders.map(([role]) => role)).toEqual(['RETENTION_OFFICER']);
    expect(restricted(ROLE_PERMISSIONS.RETENTION_OFFICER)).toHaveLength(3);
  });

  it('gives the owner role both legal permissions', () => {
    const owner = permissionsForRoles(['OWNER']);
    expect(owner.has('admin:legal:edit')).toBe(true);
    expect(owner.has('admin:legal:approve')).toBe(true);
  });

  it('counts the owner and legal approver roles as legal approvers', () => {
    expect(LEGAL_APPROVER_ROLES).toEqual(['OWNER', 'LEGAL_APPROVER']);
  });

  it('lets only the owner role issue a password reset code (OA-R13)', () => {
    const holders = Object.entries(ROLE_PERMISSIONS)
      .filter(([, permissions]) => permissions.includes('admin:account:password-reset'))
      .map(([role]) => role);
    expect(holders).toEqual(['OWNER']);
  });

  it.each(['admin:metrics:read', 'admin:promotion-link:write'] as const)(
    'gives %s to the owner role alone (OA-R9)',
    (permission) => {
      const holders = Object.entries(ROLE_PERMISSIONS)
        .filter(([, permissions]) => permissions.includes(permission))
        .map(([role]) => role);
      expect(holders).toEqual(['OWNER']);
    },
  );

  it('gives what members wrote in a survey to the owner role alone (OA-R9)', () => {
    const holders = Object.entries(ROLE_PERMISSIONS)
      .filter(([, permissions]) => permissions.includes('admin:feedback:note-review'))
      .map(([role]) => role);
    expect(holders).toEqual(['OWNER']);
  });

  it('lets only the owner role decide role changes', () => {
    expect(ROLE_CHANGE_APPROVER_ROLES).toEqual(['OWNER']);
  });
});
