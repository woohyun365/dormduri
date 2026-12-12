-- Archive target and vault target for a withdrawn member's sign-in, session and security records
-- (docs/policies/data-retention.md DR-R12). Adding enum values changes no row; nothing writes them before the API that
-- knows them runs.

-- AlterEnum
ALTER TYPE "ArchiveJobTarget" ADD VALUE 'AUTH_SECURITY_RECORD';

-- AlterEnum
ALTER TYPE "RetainedVaultObjectTarget" ADD VALUE 'AUTH_SECURITY_RECORD';
