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
  it('gives no role a restricted RRPD permission (#236, OA-R11)', () => {
    // The contract lists the three restricted permissions so a bundle can name them; no bundle holds one yet.
    expect(RESTRICTED_PERMISSIONS).toEqual([
      'admin:restricted:retained-vault-read',
      'admin:restricted:retained-vault-export',
      'admin:restricted:retention-hold',
    ]);
    expect(
      BACKOFFICE_PERMISSIONS.filter((permission) => permission.startsWith('admin:restricted:')),
    ).toEqual(RESTRICTED_PERMISSIONS);
    const granted = Object.values(ROLE_PERMISSIONS).flat() as string[];
    for (const restricted of RESTRICTED_PERMISSIONS) {
      expect(granted).not.toContain(restricted);
    }
    expect(granted.filter((permission) => permission.startsWith('admin:restricted:'))).toEqual([]);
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
    expect(permissionsForRoles(['OWNER', 'AUDITOR']).size).toBe(19);
  });

  it('gives the content role notices and FAQs and no permission that opens member personal data (D-BOF2)', () => {
    expect([...permissionsForRoles(['CONTENT_EDITOR'])]).toEqual([
      'admin:notice:edit',
      'admin:notice:publish',
      'admin:faq:edit',
      'admin:faq:publish',
    ]);
    const personalData = /^admin:(support|report|appeal):|^admin:operations:read$/u;
    expect(
      ROLE_PERMISSIONS.CONTENT_EDITOR.filter((permission) => personalData.test(permission)),
    ).toEqual([]);
  });

  it('gives the support role inquiries, reports, appeals and the operations summary, and no content edit', () => {
    expect([...permissionsForRoles(['SUPPORT_OPERATOR'])]).toEqual([
      'admin:operations:read',
      'admin:support:read',
      'admin:support:reply',
      'admin:report:read',
      'admin:report:decide',
      'admin:appeal:decide',
    ]);
    expect(
      ROLE_PERMISSIONS.SUPPORT_OPERATOR.filter((permission) =>
        /^admin:(notice|faq):/u.test(permission),
      ),
    ).toEqual([]);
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

  it('gives roles only contract permissions and never a restricted one', () => {
    // The shared contract may name a permission before any bundle holds it (contract first), so this
    // checks the bundles against the contract and not the other way round.
    const contract: readonly string[] = BACKOFFICE_PERMISSIONS;
    const granted = Object.values(ROLE_PERMISSIONS).flat();
    expect(granted.filter((permission) => !contract.includes(permission))).toEqual([]);
    expect(granted.filter((permission) => permission.startsWith('admin:restricted:'))).toEqual([]);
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

  it('lets only the owner role decide role changes', () => {
    expect(ROLE_CHANGE_APPROVER_ROLES).toEqual(['OWNER']);
  });
});
