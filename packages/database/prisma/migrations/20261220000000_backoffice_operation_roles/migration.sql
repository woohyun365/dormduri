-- Backoffice operation roles and target-view audit (docs/policies/operator-access.md OA-R9 and OA-R12). The content
-- role edits and publishes notices and FAQs; the support role handles inquiries, reports and appeals. Opening a
-- support ticket or a report case body writes a TARGET_VIEW audit row naming the target. Values are only added; no
-- row changes. The shared backoffice contract already lists both roles, so every role this enum can hold parses.

-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'CONTENT_EDITOR';
ALTER TYPE "AdminRole" ADD VALUE 'SUPPORT_OPERATOR';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'TARGET_VIEW';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'SUPPORT_TICKET';
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'REPORT_CASE';
