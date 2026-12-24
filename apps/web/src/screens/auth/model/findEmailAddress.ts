import { findEmailCodeRequestSchema } from '@repo/account-contract';
import { findEmailCopy } from './findEmailCopy';

/** What is wrong with a typed recovery address before a code is asked for ('' when nothing is): its form only. */
export function findEmailAddressError(address: string): string {
  return findEmailCodeRequestSchema.safeParse({ email: address }).success
    ? ''
    : findEmailCopy.addressFormat;
}
