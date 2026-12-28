import type { StaticImageData } from 'next/image';
import type { NotificationRowKind } from '../model/notificationRows';
import enforcementApplied from './art/enforcement-applied.webp';
import enforcementLifted from './art/enforcement-lifted.webp';
import nicknameEnforced from './art/nickname-enforced.webp';
import nicknameRestored from './art/nickname-restored.webp';
import other from './art/other.webp';
import profileFeedback from './art/profile-feedback.webp';
import reportReceived from './art/report-received.webp';
import reportResolved from './art/report-resolved.webp';
import appealResolved from './art/support-appeal-resolved.webp';
import ticketCreated from './art/support-ticket-created.webp';
import ticketReplied from './art/support-ticket-replied.webp';
import ticketResolved from './art/support-ticket-resolved.webp';

export type KindMark = { readonly picture: StaticImageData; readonly face: string };

/** What the circle before a line draws for each kind (Owner 2026-12-28 "입체 물건"): a small object on a pale face. */
export const kindMarks: Record<NotificationRowKind, KindMark> = {
  SUPPORT_TICKET_CREATED: { picture: ticketCreated, face: 'bg-mark-inquiry' },
  SUPPORT_TICKET_REPLIED: { picture: ticketReplied, face: 'bg-mark-inquiry' },
  SUPPORT_TICKET_RESOLVED: { picture: ticketResolved, face: 'bg-mark-inquiry' },
  SUPPORT_APPEAL_RESOLVED: { picture: appealResolved, face: 'bg-mark-measure' },
  REPORT_RECEIVED: { picture: reportReceived, face: 'bg-mark-report' },
  REPORT_RESOLVED: { picture: reportResolved, face: 'bg-mark-report' },
  ENFORCEMENT_APPLIED: { picture: enforcementApplied, face: 'bg-mark-measure' },
  ENFORCEMENT_LIFTED: { picture: enforcementLifted, face: 'bg-mark-positive' },
  NICKNAME_ENFORCED: { picture: nicknameEnforced, face: 'bg-mark-profile' },
  NICKNAME_RESTORED: { picture: nicknameRestored, face: 'bg-mark-profile' },
  PROFILE_FEEDBACK: { picture: profileFeedback, face: 'bg-mark-profile' },
  // The other member's letter takes the picture's place.
  CHAT_THREAD_CREATED: { picture: other, face: 'bg-mark-positive' },
  UNKNOWN: { picture: other, face: 'bg-mark-inquiry' },
};
