-- Operators take, lift and change measures without a report, and withdraw a restricted member who asks by email
-- (docs/policies/incident-enforcement.md). The next migration uses 'ACCOUNT_DELETION' in checks and an index, which
-- PostgreSQL allows only after the value has been committed. Only additions, which cannot be taken back.

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'SANCTION_IMPOSE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SANCTION_REVOKE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SANCTION_REPLACE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'CONTENT_MEASURE_RESTORE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'USER_WITHDRAWAL_REQUEST';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'SANCTION';
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'CONTENT_MEASURE';

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'ENFORCEMENT_LIFTED';

-- AlterEnum
ALTER TYPE "SafetyRetentionRequestKind" ADD VALUE 'ACCOUNT_DELETION';
