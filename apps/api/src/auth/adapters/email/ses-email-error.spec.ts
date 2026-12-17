import { describe, expect, it } from 'vitest';
import {
  SesEmailSenderError,
  describeSesProviderError,
  formatSesProviderErrorFields,
  mapSesEmailErrorCategory,
  sesProviderErrorHint,
  toSesEmailSenderError,
} from './ses-email-error.js';
import { SesCredentialsFileError } from './ses-credentials-file.js';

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

  it('keeps the provider error name, HTTP status and a fixed hint next to the category', () => {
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
      hint: 'configuration-set-missing',
    });
    expect(error.message).toBe('SES email send failed: CONFIG_INVALID');
  });

  it.each([
    ['NotFoundException', 'Configuration set <x> does not exist.', 'configuration-set-missing'],
    ['NotFoundException', 'Resource not found.', 'not-found'],
    ['MessageRejected', 'Email address is not verified.', 'identity-not-verified'],
    ['MailFromDomainNotVerifiedException', 'any', 'identity-not-verified'],
    ['AccessDeniedException', 'any', 'not-authorized'],
    ['Unknown', 'User is not authorized to perform ses:SendEmail', 'not-authorized'],
    ['UnrecognizedClientException', 'any', 'invalid-credentials'],
    ['Unknown', 'The security token included in the request is expired', 'credentials-expired'],
    ['ExpiredTokenException', 'any', 'credentials-expired'],
    ['SignatureDoesNotMatch', 'any', 'signature-mismatch'],
    [
      'CredentialsProviderError',
      'Could not load credentials from any providers',
      'credentials-missing',
    ],
    ['SendingPausedException', 'any', 'sending-paused'],
    ['TooManyRequestsException', 'any', 'quota'],
    ['AbortError', 'The operation was aborted', 'timeout'],
    ['BadRequestException', 'any', 'bad-request'],
    ['ServiceUnavailableException', 'any', 'other'],
  ] as const)('gives %s (%s) the hint %s', (name, message, hint) => {
    expect(sesProviderErrorHint(serviceError(name, message))).toBe(hint);
  });

  it.each(['missing', 'unreadable', 'malformed', 'expired'] as const)(
    'gives a credential file %s error its own hint',
    (reason) => {
      expect(describeSesProviderError(new SesCredentialsFileError(reason))).toEqual({
        name: 'SesCredentialsFileError',
        httpStatus: null,
        hint: `credentials-file-${reason}`,
      });
    },
  );

  it('keeps no provider text: addresses, ARNs, ids and odd error names do not reach the log fields', () => {
    const fields = formatSesProviderErrorFields(
      describeSesProviderError(
        serviceError(
          'Weird Name <sender@dormduri.example>',
          'Email address is not verified. sender@dormduri.example, ' +
            'arn:aws:ses:ap-northeast-2:123456789012:identity/dormduri.com ' +
            'request 0f8fad5b-d9cb-469f-a165-70867728950e from 192.0.2.10 key ASIAEXAMPLEKEY123456',
          400,
        ),
      ),
    );

    expect(fields).toBe('providerError=Other httpStatus=400 hint=identity-not-verified');
  });

  it('has no provider detail for its own config error and an unknown thrown value', () => {
    expect(new SesEmailSenderError('CONFIG_INVALID').providerError).toBeNull();
    expect(toSesEmailSenderError('boom').providerError).toEqual({
      name: 'UNKNOWN',
      httpStatus: null,
      hint: 'other',
    });
  });

  it.each(['CredentialsProviderError', 'SesCredentialsFileError'])(
    'maps %s (no usable credential) to ACCESS_DENIED',
    (name) => {
      expect(mapSesEmailErrorCategory(serviceError(name, 'no credential'))).toBe('ACCESS_DENIED');
    },
  );
});
