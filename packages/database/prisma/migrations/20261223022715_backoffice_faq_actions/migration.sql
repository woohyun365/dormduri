-- An operator writes, publishes and takes down FAQ articles in the backoffice (docs/policies/support-communication.md SC-R6,
-- operator-access.md OA-R7): the audit names of the five actions and the kind of their target. Values only: no table or
-- row changes.

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAQ_DRAFT_CREATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAQ_DRAFT_UPDATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAQ_PUBLISH';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAQ_PUBLISHED_UPDATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'FAQ_WITHDRAW';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'SUPPORT_FAQ_ARTICLE';
