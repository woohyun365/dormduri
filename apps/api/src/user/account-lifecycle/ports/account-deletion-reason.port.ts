import { Injectable } from '@nestjs/common';
import type { AccountDeletionReason } from '@repo/account-contract';
import { RequiredPort } from '#platform/composition/required-port.js';

/** Counts why members withdraw. It is not told who withdrew (data-retention.md DR-R28). */
export interface AccountDeletionReasonPort {
  countReason(reason: AccountDeletionReason | null): Promise<void>;
}

@Injectable()
export class AccountDeletionReasonRegistry
  extends RequiredPort<AccountDeletionReasonPort>
  implements AccountDeletionReasonPort
{
  countReason(reason: AccountDeletionReason | null) {
    return this.implementation.countReason(reason);
  }
}
