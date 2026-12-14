import { z } from 'zod';
import { PASSWORD_MAX_LENGTH } from '../policy/constants.js';

// Trim and lower-case before the format check, so an address typed with capitals or surrounding spaces is
// the same account (shared backoffice contract does the same).
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
export const verificationCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/);
export const passwordSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);
export const opaqueAuthTokenSchema = z
  .string()
  .regex(/^v1\.[^.]+\.[A-Za-z0-9_-]{43}$/, 'opaque auth token 형식이어야 합니다.');
