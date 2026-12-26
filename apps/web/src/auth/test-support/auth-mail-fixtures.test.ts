import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AUTH_MAIL_FIXTURES } from './auth-mail-fixtures';

const FIXTURES = new URL('../../../../api/src/user/auth/mail/__fixtures__/', import.meta.url);
const names = Object.keys(AUTH_MAIL_FIXTURES) as (keyof typeof AUTH_MAIL_FIXTURES)[];

describe('rendered auth mail fixtures', () => {
  // A mail the API starts rendering adds a fixture file, and the file alone selects this test (nx.json
  // webAuthMailFixtures): the mail preview stories show every mail the API keeps.
  it('reads every fixture file the API keeps, one entry per file', () => {
    expect(names.map((name) => `${name}.json`).sort()).toEqual(
      readdirSync(fileURLToPath(FIXTURES)).sort(),
    );
  });

  it.each(names)('reads %s from its own file as a whole mail document', (name) => {
    const mail = AUTH_MAIL_FIXTURES[name];
    expect(mail).toEqual(
      JSON.parse(readFileSync(fileURLToPath(new URL(`${name}.json`, FIXTURES)), 'utf8')),
    );
    expect(mail.subject).toEqual(expect.stringMatching(/\S/u));
    expect(mail.text).toEqual(expect.stringMatching(/\S/u));
    expect(mail.html.startsWith('<!DOCTYPE html>')).toBe(true);
  });
});
