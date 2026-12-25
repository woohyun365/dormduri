import 'reflect-metadata';
import { createHiddenLineReader } from '#user/account-lifecycle/synthetic-accounts/hidden-line-reader.js';
import { runSyntheticAccountCli } from '#user/account-lifecycle/synthetic-accounts/synthetic-account.cli.js';
import { AuthPasswordHasher } from '#user/auth/application/auth-password-hasher.service.js';
import { prepareRuntimeEnvironment } from './platform/runtime/bootstrap/prepare-runtime-environment.js';

/**
 * Synthetic account CLI entry (assembly root; commands and rules: account-lifecycle synthetic-account.cli.ts).
 *   Owner's computer:   node dist/synthetic-account-cli.js hash
 *   user host one-off:  node dist/synthetic-account-cli.js create|reset-password … (SSM document
 *                       dormduri-api-synthetic-account, the API runtime environment and secret bundle)
 * hash reads no environment variable, secret or database. create and reset-password first prepare the runtime
 * environment like the API server (main.ts: mounted or Secrets Manager secrets into the environment), then load the
 * module that validates the API configuration and opens the database.
 */
async function openService() {
  await prepareRuntimeEnvironment(process.env);
  const [{ NestFactory }, { SyntheticAccountCliModule }, { SyntheticAccountService }] =
    await Promise.all([
      import('@nestjs/core'),
      import('./synthetic-account-cli.module.js'),
      import('#user/account-lifecycle/synthetic-accounts/synthetic-account.service.js'),
    ]);
  const app = await NestFactory.createApplicationContext(SyntheticAccountCliModule, {
    logger: ['error'],
    abortOnError: false,
  });
  return { service: app.get(SyntheticAccountService), close: () => app.close() };
}

process.exitCode = await runSyntheticAccountCli(process.argv.slice(2), {
  readHiddenLine: createHiddenLineReader({
    input: process.stdin,
    prompt: (text) => process.stderr.write(text),
    exit: (code) => process.exit(code),
  }),
  hasher: new AuthPasswordHasher(),
  openService,
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
});
