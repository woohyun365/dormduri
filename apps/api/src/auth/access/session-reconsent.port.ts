// Auth access port for the legal reconsent command (AU-R156): consent that leaves nothing pending clears the
// reconsent mark of the member's sessions in the same transaction. The gate itself is AuthenticatedUserGuard.
export { clearSessionReconsentMarks } from '../sessions/session-reconsent.js';
