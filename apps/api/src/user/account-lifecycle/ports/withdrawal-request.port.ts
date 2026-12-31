import { Injectable } from '@nestjs/common';
import type { OpenSupportTicket } from '@repo/support-data-access';
import { RequiredPort } from '#platform/composition/required-port.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';

/** The withdrawal requests of a member, which are inquiries (support-communication.md SC-R4). */
export interface WithdrawalRequestPort {
  /** Writes the request as the member's inquiry, under the limit of inquiries, and returns its id. */
  send(member: AuthenticatedUserContext): Promise<string>;
  readOpen(userId: string): Promise<readonly OpenSupportTicket[]>;
  /** Closes all of them, or none when one was written to after it was read. */
  close(userId: string, requests: readonly OpenSupportTicket[]): Promise<boolean>;
}

@Injectable()
export class WithdrawalRequestRegistry
  extends RequiredPort<WithdrawalRequestPort>
  implements WithdrawalRequestPort
{
  send(member: AuthenticatedUserContext) {
    return this.implementation.send(member);
  }

  readOpen(userId: string) {
    return this.implementation.readOpen(userId);
  }

  close(userId: string, requests: readonly OpenSupportTicket[]) {
    return this.implementation.close(userId, requests);
  }
}
