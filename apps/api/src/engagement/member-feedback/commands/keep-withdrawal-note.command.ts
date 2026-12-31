import { Injectable } from '@nestjs/common';
import { PrismaService } from '#platform/database/prisma.service.js';
import { WithdrawalNoteCollection } from '../withdrawal-note/withdrawal-note-collection.service.js';

/**
 * Keeps what a member wrote while withdrawing with its period only (docs/policies/data-retention.md DR-R31). While the
 * privacy policy in effect does not say so, the note is dropped.
 */
@Injectable()
export class KeepWithdrawalNoteCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly collection: WithdrawalNoteCollection,
  ) {}

  async execute({ periodId, note }: { periodId: string; note: string }): Promise<void> {
    if (!(await this.collection.isOpen())) return;
    // Not `create`: that reads the row back, and the API may only add notes.
    await this.prisma.memberFeedbackNote.createMany({ data: [{ periodId, body: note }] });
  }
}
