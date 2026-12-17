import { prepareRuntimeEnvironment } from './platform/runtime/bootstrap/prepare-runtime-environment.js';

/**
 * SES mail config check entry (rules: auth/adapters/email/ses-preflight.ts).
 *   user host one-off:  node dist/ses-preflight-cli.js (compose service `mail-preflight`, run by the API deploy
 *                       document before rollout with the new API image, the API environment, the secret release
 *                       and the SES credential file)
 * Prepares the runtime environment like the API server (mounted secrets into the environment), then reads only the
 * email config. Exit 0 when every check passes, 1 otherwise. Output lines carry no address or identifier.
 */
async function main(): Promise<number> {
  await prepareRuntimeEnvironment(process.env);
  const [
    { default: emailConfig },
    { createSesEmailClient, resolveSesEmailConfig },
    { runSesPreflight },
  ] = await Promise.all([
    import('./auth/adapters/email/email.config.js'),
    import('./auth/adapters/email/ses-email-sender.service.js'),
    import('./auth/adapters/email/ses-preflight.js'),
  ]);
  const settings = emailConfig();
  const client = createSesEmailClient(resolveSesEmailConfig(settings));
  const result = await runSesPreflight(settings, client, {
    production: process.env.NODE_ENV === 'production',
  });
  for (const line of result.lines) {
    process.stdout.write(`${line}\n`);
  }
  return result.ok ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  const name = error instanceof Error ? error.name : typeof error;
  process.stdout.write(`MAIL_CONFIG check=setup result=failed errorType=${name}\n`);
  process.exitCode = 1;
}
