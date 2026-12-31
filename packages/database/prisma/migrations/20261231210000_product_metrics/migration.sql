-- Counts how the service is used, as sums that name no member, and keeps where a member came from for a year
-- (docs/policies/operational-observability.md OO-R6, docs/policies/data-retention.md DR-R29, DR-R30). New tables and one
-- empty column: no existing value changes and an API of the release before keeps working. One explicit transaction keeps a
-- failed run from leaving half of it.
BEGIN;

-- AlterTable
ALTER TABLE "UserAccount" ADD COLUMN     "uncountedAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "ProductMetricCount" (
    "startsOn" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "axis" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "ProductMetricCount_pkey" PRIMARY KEY ("startsOn","metric","axis","value")
);

-- CreateTable
CREATE TABLE "ProductMetricCohort" (
    "startsOn" DATE NOT NULL,
    "metric" TEXT NOT NULL,
    "cohortKind" TEXT NOT NULL,
    "cohort" TEXT NOT NULL,
    "axis" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "weeksLater" INTEGER NOT NULL,
    "initialCount" INTEGER NOT NULL,
    "stayedCount" INTEGER NOT NULL,

    CONSTRAINT "ProductMetricCohort_pkey" PRIMARY KEY ("startsOn","metric","cohortKind","cohort","axis","value")
);

-- CreateTable
CREATE TABLE "ProductMetricPeriod" (
    "kind" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "computedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ProductMetricPeriod_pkey" PRIMARY KEY ("kind","startsOn")
);

-- CreateTable
CREATE TABLE "SignupAttribution" (
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "entryPage" TEXT NOT NULL,
    "promotionLinkId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SignupAttribution_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PromotionLink" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "page" TEXT NOT NULL,
    "utmSource" TEXT NOT NULL,
    "utmMedium" TEXT NOT NULL,
    "utmCampaign" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PromotionLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductMetricPeriod_startsOn_idx" ON "ProductMetricPeriod"("startsOn");

-- CreateIndex
CREATE INDEX "SignupAttribution_createdAt_userId_idx" ON "SignupAttribution"("createdAt", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PromotionLink_utmSource_utmMedium_utmCampaign_key" ON "PromotionLink"("utmSource", "utmMedium", "utmCampaign");

-- AddForeignKey
ALTER TABLE "SignupAttribution" ADD CONSTRAINT "SignupAttribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignupAttribution" ADD CONSTRAINT "SignupAttribution_promotionLinkId_fkey" FOREIGN KEY ("promotionLinkId") REFERENCES "PromotionLink"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A total or a cohort without anyone has no row; the period row says it was counted.
ALTER TABLE "ProductMetricCount" ADD CONSTRAINT "ProductMetricCount_count_check" CHECK ("count" > 0);
ALTER TABLE "ProductMetricCohort" ADD CONSTRAINT "ProductMetricCohort_counts_check"
  CHECK ("weeksLater" >= 0 AND "initialCount" > 0 AND "stayedCount" >= 0);

COMMIT;
