import { Injectable } from '@nestjs/common';
import { PrivacyPolicyRowsReader } from '#compliance/legal/queries/privacy-policy-rows.reader.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  WITHDRAWAL_NOTE_POLICY_ROW,
  WITHDRAWAL_NOTE_POLICY_TABLE,
} from './withdrawal-note-policy-row.js';

/**
 * Whether the service takes what a member writes while withdrawing (docs/policies/account.md AC-R23). The page that shows
 * the field and the write that keeps the note both ask here.
 */
@Injectable()
export class WithdrawalNoteCollection extends PrivacyPolicyRowsReader {
  constructor(prisma: PrismaService) {
    super(prisma, { caption: WITHDRAWAL_NOTE_POLICY_TABLE, rows: [WITHDRAWAL_NOTE_POLICY_ROW] });
  }

  async isOpen(): Promise<boolean> {
    return (await this.disclosedSince()) !== null;
  }
}
