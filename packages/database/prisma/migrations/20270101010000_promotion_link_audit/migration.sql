-- Making and ending a promotion link is an operator action in the audit log (docs/policies/operator-access.md OA-R7). Only
-- new enum values: the image before this one keeps working. The values are not used here, so one explicit transaction
-- holds them, and a failed run leaves none of it.
BEGIN;

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'PROMOTION_LINK_CREATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PROMOTION_LINK_END';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'PROMOTION_LINK';

COMMIT;
