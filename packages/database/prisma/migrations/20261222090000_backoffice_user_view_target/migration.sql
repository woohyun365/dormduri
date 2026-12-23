-- Audit target of an operator's view of one member (docs/policies/operator-access.md OA-R12). Adding an enum value changes
-- no row; nothing writes it before the backoffice API that knows it runs. A backoffice image from before this change
-- fails to list audit rows with the new value: once such a row exists, fix forward instead of rolling back.

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'USER_ACCOUNT';
