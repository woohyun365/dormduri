import { loginOperator } from '../support/ops-operators';
import { BACKOFFICE_WEB_URL } from '../support/ports';
import { test } from '../support/ops-recording';

/**
 * The seed operators reach the backoffice through its login screen, and one of them again from a new browser: the
 * journeys that follow log the same operators in once each, so the stored passkey counter must carry on. What each
 * role may do is apps/backoffice-web/e2e/operator-roles.spec.ts.
 */
test('seed operators log in with password and passkey, and again from a new browser', async ({
  openRecordedContext,
}) => {
  const backoffice = { baseURL: BACKOFFICE_WEB_URL };
  await loginOperator(await openRecordedContext('content', backoffice), 'operator-content');
  await loginOperator(await openRecordedContext('support', backoffice), 'operator-support');
  await loginOperator(await openRecordedContext('support-again', backoffice), 'operator-support');
});
