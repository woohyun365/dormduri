-- Backoffice access to retained personal data (docs/policies/operator-access.md OA-R9 and OA-R11, data-retention.md). One
-- role holds the restricted permissions, and opening, holding or releasing retained data is an approval request of its own
-- kind. The access log and the retention case point at the backoffice approval request and audit event instead of keeping
-- operator free text. Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving
-- half of it. The new enum values are compared as text here: a value added in a transaction cannot be used in it.
BEGIN;

-- AlterEnum
ALTER TYPE "AdminRole" ADD VALUE 'RETENTION_OFFICER';

-- AlterEnum
ALTER TYPE "AdminApprovalRequestKind" ADD VALUE 'RETENTION_DISCLOSURE';
ALTER TYPE "AdminApprovalRequestKind" ADD VALUE 'RETENTION_HOLD';
ALTER TYPE "AdminApprovalRequestKind" ADD VALUE 'RETENTION_HOLD_RELEASE';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_DISCLOSURE_REQUEST';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_HOLD_REQUEST';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_HOLD_RELEASE_REQUEST';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_REQUEST_APPROVE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_REQUEST_REJECT';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_REQUEST_CANCEL';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_DISCLOSE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_HOLD_PLACE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_HOLD_RELEASE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'RETENTION_LOOKUP';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'RETAINED_IDENTITY';
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'RETAINED_VAULT_OBJECT';
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'RETENTION_CASE';

-- AlterEnum
ALTER TYPE "RetentionAccessResult" ADD VALUE 'EXPORTED';

-- DropIndex
DROP INDEX "RetentionAccessLog_accessedBy_createdAt_idx";

-- AlterTable
ALTER TABLE "AdminApprovalRequest" ADD COLUMN     "consumedAt" TIMESTAMPTZ(3),
ADD COLUMN     "evidenceDocumentNumber" TEXT,
ADD COLUMN     "retentionAccessReason" "RetentionAccessReason",
ADD COLUMN     "retentionCaseId" TEXT,
ADD COLUMN     "retentionHoldReason" "RetentionCaseReason",
ADD COLUMN     "retentionHoldUntil" TIMESTAMPTZ(3),
ADD COLUMN     "retentionIdentityItems" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "retentionIncludeExport" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "retentionLegalHoldReason" "LegalHoldReason",
ADD COLUMN     "retentionReleaseReason" TEXT,
ADD COLUMN     "retentionTargetIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "retentionTargetType" "RetentionAccessTargetType";

-- AlterTable
ALTER TABLE "RetentionAccessLog" DROP COLUMN "accessedBy",
DROP COLUMN "approvalReference",
DROP COLUMN "purpose",
ADD COLUMN     "adminApprovalRequestId" TEXT,
ADD COLUMN     "adminAuditEventId" TEXT,
ADD COLUMN     "returnedItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "RetentionCase" DROP COLUMN "approvalReference",
ADD COLUMN     "adminApprovalRequestId" TEXT,
ADD COLUMN     "reviewDueAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "RetainedIdentity_emailHash_idx" ON "RetainedIdentity"("emailHash");

-- CreateIndex
CREATE INDEX "RetentionAccessLog_adminApprovalRequestId_idx" ON "RetentionAccessLog"("adminApprovalRequestId");

-- One approval request opens a retention case at most once, so running it again finds the same case.
CREATE UNIQUE INDEX "RetentionCase_adminApprovalRequestId_key"
  ON "RetentionCase"("adminApprovalRequestId")
  WHERE "adminApprovalRequestId" IS NOT NULL;

-- One approval request opens each target successfully at most once; other targets of the request and denials are free.
-- Every result other than DENIED is a success.
CREATE UNIQUE INDEX "RetentionAccessLog_request_identity_success_key"
  ON "RetentionAccessLog"("adminApprovalRequestId", "retainedIdentityId")
  WHERE "result" <> 'DENIED' AND "retainedIdentityId" IS NOT NULL;
CREATE UNIQUE INDEX "RetentionAccessLog_request_vault_object_success_key"
  ON "RetentionAccessLog"("adminApprovalRequestId", "retainedVaultObjectId")
  WHERE "result" <> 'DENIED' AND "retainedVaultObjectId" IS NOT NULL;

-- A success names its approval request, its audit event and the target of its type, or the two indexes above would not
-- see it. NOT VALID: rows written before this migration named an operator instead and end with their own deadline.
ALTER TABLE "RetentionAccessLog"
  ADD CONSTRAINT "RetentionAccessLog_success_reference_check"
  CHECK (
    "result" = 'DENIED'
    OR (
      "adminApprovalRequestId" IS NOT NULL
      AND "adminAuditEventId" IS NOT NULL
      AND ("targetType" = 'IDENTITY_ANCHOR') = ("retainedIdentityId" IS NOT NULL)
      AND ("targetType" = 'VAULT_OBJECT') = ("retainedVaultObjectId" IS NOT NULL)
    )
  ) NOT VALID;

-- Only the three retention kinds use the retention columns.
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_columns_check"
  CHECK (
    "kind"::text IN ('RETENTION_DISCLOSURE', 'RETENTION_HOLD', 'RETENTION_HOLD_RELEASE')
    OR (
      num_nonnulls(
        "evidenceDocumentNumber", "retentionTargetType", "retentionAccessReason", "retentionHoldReason",
        "retentionLegalHoldReason", "retentionHoldUntil", "retentionCaseId", "retentionReleaseReason", "consumedAt"
      ) = 0
      AND COALESCE(cardinality("retentionTargetIds"), 0) = 0
      AND COALESCE(cardinality("retentionIdentityItems"), 0) = 0
      AND NOT "retentionIncludeExport"
    )
  );

-- A retention request rests on a document number and carries no free text and no role target (OA-R7, OA-R11).
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_evidence_check"
  CHECK (
    "kind"::text NOT IN ('RETENTION_DISCLOSURE', 'RETENTION_HOLD', 'RETENTION_HOLD_RELEASE')
    OR (
      "evidenceDocumentNumber" IS NOT NULL
      AND "evidenceDocumentNumber" ~ '^[A-Za-z0-9가-힣._/-]{1,64}$'
      AND num_nonnulls("requestReason", "targetAccountId", "targetRole") = 0
    )
  );

-- Opening and holding name 1 to 1000 targets of one type; a release names the case whose holds end.
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_target_check"
  CHECK (
    ("kind"::text IN ('RETENTION_DISCLOSURE', 'RETENTION_HOLD')) = ("retentionTargetType" IS NOT NULL)
    AND ("kind"::text IN ('RETENTION_DISCLOSURE', 'RETENTION_HOLD'))
      = (COALESCE(cardinality("retentionTargetIds"), 0) BETWEEN 1 AND 1000)
    AND COALESCE(cardinality("retentionTargetIds"), 0) <= 1000
    AND ("kind"::text <> 'RETENTION_HOLD_RELEASE' OR "retentionCaseId" IS NOT NULL)
    AND ("retentionCaseId" IS NULL OR "kind"::text IN ('RETENTION_HOLD', 'RETENTION_HOLD_RELEASE'))
  );

-- An opening names its reason, the identifier items of an anchor (a vault object opens whole) and may include an export for
-- a law enforcement request or a dispute only.
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_disclosure_check"
  CHECK (
    ("kind"::text = 'RETENTION_DISCLOSURE') = ("retentionAccessReason" IS NOT NULL)
    AND ("kind"::text = 'RETENTION_DISCLOSURE' AND COALESCE("retentionTargetType" = 'IDENTITY_ANCHOR', false))
      = (COALESCE(cardinality("retentionIdentityItems"), 0) > 0)
    AND COALESCE("retentionIdentityItems" <@ ARRAY['EMAIL', 'ORIGINAL_USER_ID'], true)
    AND (
      NOT "retentionIncludeExport"
      OR COALESCE("retentionAccessReason" IN ('LAW_ENFORCEMENT_REQUEST', 'DISPUTE_RESPONSE'), false)
    )
  );

-- A hold names one of four reasons, its kind when it is a legal hold, and an end unless it is a legal hold. A release names
-- its reason code.
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_hold_check"
  CHECK (
    ("kind"::text = 'RETENTION_HOLD') = ("retentionHoldReason" IS NOT NULL)
    AND COALESCE(
      "retentionHoldReason" IN ('LEGAL_HOLD', 'DISPUTE_RESPONSE', 'REPORT_REVIEW', 'ENFORCEMENT_RECORD'),
      true
    )
    AND COALESCE("retentionHoldReason" = 'LEGAL_HOLD', false) = ("retentionLegalHoldReason" IS NOT NULL)
    AND ("retentionHoldUntil" IS NULL OR "kind"::text = 'RETENTION_HOLD')
    AND ("kind"::text <> 'RETENTION_HOLD' OR "retentionHoldUntil" IS NOT NULL OR "retentionLegalHoldReason" IS NOT NULL)
    AND ("kind"::text = 'RETENTION_HOLD_RELEASE') = ("retentionReleaseReason" IS NOT NULL)
    AND COALESCE("retentionReleaseReason" ~ '^[A-Z][A-Z0-9_]{0,63}$', true)
  );

-- Only an approved request is opened or carried out.
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_consumed_check"
  CHECK ("consumedAt" IS NULL OR "status" = 'APPROVED');

COMMIT;
