import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { EntrySource } from '@repo/product-metrics-contract';
import { RequiredPort } from '#platform/composition/required-port.js';

/** Keeps where a new member came from. It returns at once and never fails, so the signup neither waits nor breaks. */
export interface SignupSourceRecordPort {
  record(input: { userId: string; source: EntrySource }): void;
}

@Injectable()
export class SignupSourceRecordRegistry
  extends RequiredPort<SignupSourceRecordPort>
  implements SignupSourceRecordPort
{
  record(input: { userId: string; source: EntrySource }) {
    this.implementation.record(input);
  }
}

/** Deletes where a member came from in the withdrawal transaction (data-retention.md DR-R30). */
export interface SignupSourceErasePort {
  eraseTx(tx: Prisma.TransactionClient, userId: string): Promise<void>;
}

@Injectable()
export class SignupSourceEraseRegistry
  extends RequiredPort<SignupSourceErasePort>
  implements SignupSourceErasePort
{
  eraseTx(tx: Prisma.TransactionClient, userId: string) {
    return this.implementation.eraseTx(tx, userId);
  }
}
