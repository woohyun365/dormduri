-- An operator ends every session of a member in the backoffice (docs/policies/authentication.md AU-R155,
-- docs/policies/account.md AC-R21): the audit name of the action, the account change it writes, and the admin audit event
-- that change names. The rows that exist were written by the member or the system, so the column stays null in them.

-- AlterEnum
ALTER TYPE "AccountChangeActorType" ADD VALUE 'ADMIN';

-- AlterEnum
ALTER TYPE "AccountChangeEventType" ADD VALUE 'SESSIONS_ENDED_BY_OPERATOR';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'USER_SESSIONS_END';

-- AlterTable
ALTER TABLE "AccountChangeEvent" ADD COLUMN     "operatorAuditEventId" TEXT;

-- A change names an admin audit event exactly when an operator made it. The actor is compared as text: a value added to an
-- enum cannot be used in the transaction that adds it.
ALTER TABLE "AccountChangeEvent"
  ADD CONSTRAINT "AccountChangeEvent_operator_audit_check"
  CHECK (("actorType"::text = 'ADMIN') = ("operatorAuditEventId" IS NOT NULL));
