import { Injectable } from '@nestjs/common';
import type { AccountDeletionReason } from '@repo/account-contract';
import { RequiredPort } from '#platform/composition/required-port.js';

export interface AccountDeletionAnswer {
  readonly reason: AccountDeletionReason | null;
  /** What the member wrote with the reason. */
  readonly note: string | null;
}

/** Collects why members withdraw. It is not told who withdrew (data-retention.md DR-R28, DR-R31). */
export interface AccountDeletionReasonPort {
  /** Settles once the reason is counted. The note is kept or lost without the caller hearing of it. */
  collect(answer: AccountDeletionAnswer): Promise<void>;
  /** Whether a note is taken now (docs/policies/account.md AC-R23). */
  takesNote(): Promise<boolean>;
}

@Injectable()
export class AccountDeletionReasonRegistry
  extends RequiredPort<AccountDeletionReasonPort>
  implements AccountDeletionReasonPort
{
  collect(answer: AccountDeletionAnswer) {
    return this.implementation.collect(answer);
  }

  takesNote() {
    return this.implementation.takesNote();
  }
}
