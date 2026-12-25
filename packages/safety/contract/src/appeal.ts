import { z } from 'zod';
import { isoDateTimeStringSchema } from './date.js';

// The member's own appeal ticket that points at a report or an enforcement notice. A detail carries the latest such
// ticket (a re-inquiry after RESOLVED opens a new ticket, support-communication.md). The status values are the support
// ticket status values; they live here because the safety contract does not import @repo/shared
// (packages/safety/contract/README.md), and an API spec keeps them equal to the support ticket status values.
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

// The operator's final decision on an appeal against a measure: it stands, was taken back, or another took its place.
export const memberAppealDecisionSchema = z.strictObject({
  outcome: z.enum(['UPHELD', 'REVOKED', 'CHANGED']),
  decidedAt: isoDateTimeStringSchema,
});

export type MemberAppealDecision = z.infer<typeof memberAppealDecisionSchema>;
export type MemberAppealTicketStatus = z.infer<typeof memberAppealTicketStatusSchema>;
export type MemberAppealTicket = z.infer<typeof memberAppealTicketSchema>;
