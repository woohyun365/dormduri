import { describe, expect, it } from 'vitest';
import {
  SesEmailSenderError,
  mapSesEmailErrorCategory,
  sanitizeSesProviderSummary,
  toSesEmailSenderError,
} from './ses-email-error.js';

function awsError(name: string) {
  return Object.assign(new Error(`raw ${name} provider detail`), { name });
}

describe('SES email error mapping', () => {
  it.each([
    ['AccessDeniedException', 'ACCESS_DENIED'],
    ['BadRequestException', 'CONFIG_INVALID'],
    ['MessageRejected', 'MESSAGE_REJECTED'],
    ['MailFromDomainNotVerifiedException', 'MESSAGE_REJECTED'],
    ['TooManyRequestsException', 'THROTTLED'],
    ['ServiceUnavailableException', 'TRANSIENT'],
    ['UnexpectedProviderError', 'UNKNOWN'],
  ] as const)('maps %s to %s', (name, category) => {
    expect(mapSesEmailErrorCategory(awsError(name))).toBe(category);
  });

  it('wraps raw provider errors with bounded category only', () => {
    const error = toSesEmailSenderError(awsError('TooManyRequestsException'));

    expect(error).toBeInstanceOf(SesEmailSenderError);
    expect(error.providerErrorCategory).toBe('THROTTLED');
    expect(error.message).toBe('SES email send failed: THROTTLED');
    expect(error.message).not.toContain('raw');
  });
});

describe('SES provider error detail', () => {
  function serviceError(name: string, message: string, httpStatusCode?: number) {
    return Object.assign(new Error(message), {
      name,
      ...(httpStatusCode === undefined ? {} : { $metadata: { httpStatusCode } }),
    });
  }

  it('keeps the provider error name, HTTP status and a safe summary next to the category', () => {
    const error = toSesEmailSenderError(
      serviceError(
        'NotFoundException',
        'Configuration set <dormduri-production> does not exist.',
        404,
      ),
    );

    expect(error.providerErrorCategory).toBe('CONFIG_INVALID');
    expect(error.providerError).toEqual({
      name: 'NotFoundException',
      httpStatus: 404,
      summary: 'Configuration set <dormduri-production> does not exist.',
    });
    expect(error.message).toBe('SES email send failed: CONFIG_INVALID');
  });

  it('removes addresses, ARNs, account numbers, ids and key ids from the summary', () => {
    const summary = sanitizeSesProviderSummary(
      'Email address is not verified. The following identities failed the check in region AP-NORTHEAST-2: ' +
        'sender@dormduri.example, arn:aws:ses:ap-northeast-2:123456789012:identity/dormduri.com ' +
        'request 0f8fad5b-d9cb-469f-a165-70867728950e from 192.0.2.10 key ASIAEXAMPLEKEY123456 account 123456789012',
    );

    expect(summary).not.toMatch(/@|arn:|123456789012|0f8fad5b|192\.0\.2|ASIAEXAMPLE/u);
    expect(summary).toContain('<email>');
    expect(summary).toContain('<arn>');
    expect(summary).toContain('<id>');
    expect(summary).toContain('<ip>');
    expect(summary).toContain('<key-id>');
    expect(summary).toContain('<number>');
  });

  it('bounds the summary length and folds control characters', () => {
    const summary = sanitizeSesProviderSummary(`line one\nline two\t${'x'.repeat(400)}`);

    expect(summary).not.toMatch(/[\n\t]/u);
    expect(summary?.length).toBeLessThanOrEqual(200);
  });

  it('has no provider detail for its own config error and an unknown thrown value', () => {
    expect(new SesEmailSenderError('CONFIG_INVALID').providerError).toBeNull();
    expect(toSesEmailSenderError('boom').providerError).toEqual({
      name: 'UNKNOWN',
      httpStatus: null,
      summary: null,
    });
  });

  it.each(['CredentialsProviderError', 'SesCredentialsFileError'])(
    'maps %s (no usable credential) to ACCESS_DENIED',
    (name) => {
      expect(mapSesEmailErrorCategory(serviceError(name, 'no credential'))).toBe('ACCESS_DENIED');
    },
  );
});
