import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';

// The member's own appeal ticket that points at a report or an enforcement notice (Report operations D-RP2·D-RP3).
// The status values are the support ticket status values. They live here because the safety contract does not
// import @repo/shared (packages/safety/contract/README.md).
export const memberAppealTicketStatusSchema = z.enum([
  'OPEN',
  'WAITING_USER',
  'WAITING_OPERATOR',
  'RESOLVED',
  'CLOSED',
]);

export const memberAppealTicketSchema = z.strictObject({
  id: z.string().trim().min(1).max(128),
  status: memberAppealTicketStatusSchema,
  submittedAt: isoDateTimeStringSchema,
});

export type MemberAppealTicketStatus = z.infer<typeof memberAppealTicketStatusSchema>;
export type MemberAppealTicket = z.infer<typeof memberAppealTicketSchema>;
