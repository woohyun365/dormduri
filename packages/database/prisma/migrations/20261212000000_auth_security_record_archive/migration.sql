-- Archive target and vault target for a withdrawn member's sign-in, session and security records
-- (docs/policies/data-retention.md DR-R12). Adding enum values changes no row; nothing writes them before the API that
-- knows them runs. An API image from before this change fails to read a vault row with the new value, which stops its
-- whole vault disposal: once a withdrawn member's records are in the vault, fix forward instead of rolling back.

-- AlterEnum
ALTER TYPE "ArchiveJobTarget" ADD VALUE 'AUTH_SECURITY_RECORD';

-- AlterEnum
ALTER TYPE "RetainedVaultObjectTarget" ADD VALUE 'AUTH_SECURITY_RECORD';
