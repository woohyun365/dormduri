import { z } from 'zod';

/**
 * Journey steps only the browser sees (D-PO7): the login and password change screens and each of the four signup
 * steps (ids from the Web signup step list, lower-cased), entered or left before the step was done. The API counts
 * signup completion itself, so it has no browser step. The Web sends one name through its BFF; the API counts it on
 * the product journey counter and reads nothing else from the request.
 */
export const AUTH_JOURNEY_SIGNAL_STEPS = [
  'login_entered',
  'login_left',
  'password_change_entered',
  'password_change_left',
  'signup_email_verification_entered',
  'signup_email_verification_left',
  'signup_legal_consent_entered',
  'signup_legal_consent_left',
  'signup_account_credentials_entered',
  'signup_account_credentials_left',
  'signup_academic_identity_entered',
  'signup_academic_identity_left',
] as const;

export const authJourneySignalStepSchema = z.enum(AUTH_JOURNEY_SIGNAL_STEPS);

/** `POST /auth/journey/signal`: one step name and nothing that names the user, session or device. */
export const authJourneySignalRequestSchema = z.strictObject({
  step: authJourneySignalStepSchema,
});

export type AuthJourneySignalStep = z.infer<typeof authJourneySignalStepSchema>;
export type AuthJourneySignalRequest = z.infer<typeof authJourneySignalRequestSchema>;
