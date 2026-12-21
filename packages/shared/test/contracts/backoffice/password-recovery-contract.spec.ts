import { describe, expect, it } from 'vitest';
import {
  BACKOFFICE_PASSWORD_MAX_LENGTH,
  BACKOFFICE_PASSWORD_MIN_LENGTH,
  backofficePermissionSchema,
  passwordChangeRequestSchema,
  passwordResetCompleteRequestSchema,
  passwordResetIssuedResponseSchema,
} from '@repo/shared/backoffice';

const RESET_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const CODE = 'C'.repeat(43);
const PASSWORD = 'p'.repeat(BACKOFFICE_PASSWORD_MIN_LENGTH);

describe('backoffice password recovery contract', () => {
  it('names the permission that issues a reset code', () => {
    expect(backofficePermissionSchema.safeParse('admin:account:password-reset').success).toBe(true);
  });

  it('a password change carries the new password and nothing else', () => {
    expect(passwordChangeRequestSchema.parse({ newPassword: PASSWORD })).toEqual({
      newPassword: PASSWORD,
    });
    for (const refused of [
      {},
      { newPassword: PASSWORD, currentPassword: PASSWORD },
      { newPassword: PASSWORD, accountId: RESET_ID },
    ]) {
      expect(passwordChangeRequestSchema.safeParse(refused).success).toBe(false);
    }
  });

  it('a reset is completed with the code alone, without naming an account', () => {
    expect(
      passwordResetCompleteRequestSchema.parse({ code: ` ${CODE} `, newPassword: PASSWORD }),
    ).toEqual({ code: CODE, newPassword: PASSWORD });
    for (const refused of [
      { newPassword: PASSWORD },
      { code: 'C'.repeat(15), newPassword: PASSWORD },
      { code: 'C'.repeat(129), newPassword: PASSWORD },
      { code: CODE, newPassword: PASSWORD, email: 'owner@backoffice.test' },
    ]) {
      expect(passwordResetCompleteRequestSchema.safeParse(refused).success).toBe(false);
    }
  });

  it('both requests hold the new password to the operator password length', () => {
    const longest = 'p'.repeat(BACKOFFICE_PASSWORD_MAX_LENGTH);
    expect(passwordChangeRequestSchema.safeParse({ newPassword: longest }).success).toBe(true);
    expect(
      passwordResetCompleteRequestSchema.safeParse({ code: CODE, newPassword: longest }).success,
    ).toBe(true);
    for (const newPassword of [PASSWORD.slice(1), `${longest}p`]) {
      expect(passwordChangeRequestSchema.safeParse({ newPassword }).success).toBe(false);
      expect(
        passwordResetCompleteRequestSchema.safeParse({ code: CODE, newPassword }).success,
      ).toBe(false);
    }
  });

  it('an issued reset code comes with its id and expiry', () => {
    const issued = { resetId: RESET_ID, code: CODE, expiresAt: '2026-12-21T04:15:00.000Z' };
    expect(passwordResetIssuedResponseSchema.parse(issued)).toEqual(issued);
    for (const refused of [
      { ...issued, resetId: 'reset-1' },
      { ...issued, code: 'C'.repeat(15) },
      { ...issued, expiresAt: '2026-12-21' },
    ]) {
      expect(passwordResetIssuedResponseSchema.safeParse(refused).success).toBe(false);
    }
  });
});
