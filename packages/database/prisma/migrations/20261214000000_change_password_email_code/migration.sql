-- Email-code password change (docs/policies/authentication.md AU-R157). A signed-in member who does not know the
-- current password confirms the change with a code mailed to the account address. The code and its grant use their
-- own purpose so a change grant never resets a password and a reset grant never changes one, and the code mail has
-- its own kind. Values are only added; no row changes.

-- AlterEnum
ALTER TYPE "VerificationCodePurpose" ADD VALUE 'CHANGE_PASSWORD';

-- AlterEnum
ALTER TYPE "AuthMailKind" ADD VALUE 'PASSWORD_CHANGE_VERIFICATION';
