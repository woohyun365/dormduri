-- The random value a session renewal makes its tokens from, together with the token it replaces
-- (docs/policies/authentication.md AU-R85). Tokens themselves are still stored as hashes only. A session renewed before
-- this column has none and is judged as before.

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "renewalSeed" TEXT;
