import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { createInterface } from 'node:readline';
import { runSyntheticAccountCli } from './account-lifecycle/synthetic-accounts/synthetic-account.cli.js';
import { SyntheticAccountService } from './account-lifecycle/synthetic-accounts/synthetic-account.service.js';
import { AuthPasswordHasher } from './auth/application/auth-password-hasher.service.js';
import { API_CONFIG_MODULE_OPTIONS } from './config/composition/api-config.registry.js';
import { PrismaModule } from './platform/database/prisma.module.js';
import { DisplayIdentityModule } from './profiles/identity/display/display-identity.module.js';

/**
 * Synthetic account CLI entry (assembly root; commands and rules: account-lifecycle synthetic-account.cli.ts).
 *   Owner's computer:   node dist/synthetic-account-cli.js hash
 *   user host one-off:  node dist/synthetic-account-cli.js create|reset-password … (SSM document
 *                       dormduri-api-synthetic-account, the API runtime environment and secret bundle)
 * create and reset-password open only the database and nickname policy modules, not the HTTP app or its jobs.
 */
@Module({
  imports: [ConfigModule.forRoot(API_CONFIG_MODULE_OPTIONS), PrismaModule, DisplayIdentityModule],
  providers: [SyntheticAccountService],
})
class SyntheticAccountCliModule {}

const CTRL_C = '\x03';
const BACKSPACE = ['\x7f', '\b'];
let pipedInput: AsyncIterator<string> | undefined;

// A terminal reads one line with echo off; piped input (a password manager command) reads its next line.
async function readHiddenLine(prompt: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) {
    pipedInput ??= createInterface({ input, terminal: false })[Symbol.asyncIterator]();
    const next = await pipedInput.next();
    return next.done ? '' : String(next.value);
  }
  process.stderr.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding('utf8');
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk: string) => {
      for (const character of chunk) {
        if (character === CTRL_C) {
          input.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        if (character === '\r' || character === '\n') {
          input.off('data', onData);
          input.setRawMode(false);
          input.pause();
          process.stderr.write('\n');
          resolve(value);
          return;
        }
        if (BACKSPACE.includes(character)) value = value.slice(0, -1);
        else value += character;
      }
    };
    input.on('data', onData);
  });
}

process.exitCode = await runSyntheticAccountCli(process.argv.slice(2), {
  readHiddenLine,
  hasher: new AuthPasswordHasher(),
  async openService() {
    const app = await NestFactory.createApplicationContext(SyntheticAccountCliModule, {
      logger: ['error'],
      abortOnError: false,
    });
    return { service: app.get(SyntheticAccountService), close: () => app.close() };
  },
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
});
