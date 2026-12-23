-- An operator answers, resolves or closes a support ticket in the backoffice (docs/policies/support-communication.md SC-R2,
-- operator-access.md): the audit names of the three actions, and the member notification of a ticket resolved or closed
-- without an answer (docs/policies/notification-inbox.md NI-R13). Values only: no table or row changes.

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'SUPPORT_TICKET_RESOLVED' AFTER 'SUPPORT_TICKET_REPLIED';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUPPORT_TICKET_REPLY';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUPPORT_TICKET_RESOLVE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SUPPORT_TICKET_CLOSE';
