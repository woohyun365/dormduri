import { describe, expect, it, vi } from 'vitest';
import { AUTH_CLIENT_KIND_HEADER, AUTH_RESTRICTED_SESSION_HEADER } from '@repo/account-contract';
import {
  AUTH_CLIENT_KIND_REQUEST_HEADER,
  AUTH_RESTRICTED_SESSION_REQUEST_HEADER,
  resolveAuthRequestContext,
} from './auth-request-context.decorator.js';

describe('auth HTTP metadata extraction', () => {
  it.each([
    [{ headers: {} }, { requestIp: null, userAgent: null }],
    [
      { headers: { 'user-agent': 'header-agent' }, ip: 'ip' },
      { requestIp: 'ip', userAgent: 'header-agent' },
    ],
    [{ headers: { 'user-agent': ['first', 'second'] } }, { requestIp: null, userAgent: null }],
    [
      { headers: { 'user-agent': '' }, ip: '' },
      { requestIp: '', userAgent: '' },
    ],
    [
      { headers: { 'user-agent': '  ' }, ip: '  ' },
      { requestIp: '  ', userAgent: '  ' },
    ],
    [
      { headers: { 'user-agent': 'header' }, get: () => 'method' },
      { requestIp: null, userAgent: 'method' },
    ],
    [
      { headers: { 'user-agent': 'header' }, get: () => undefined },
      { requestIp: null, userAgent: null },
    ],
    [
      { headers: { 'user-agent': 'header' }, get: () => '' },
      { requestIp: null, userAgent: '' },
    ],
  ])('preserves metadata from %j', (source, expected) => {
    expect(resolveAuthRequestContext(source)).toEqual(expected);
  });

  it('calls the native getter with its receiver and canonical header name', () => {
    const source = {
      headers: { 'user-agent': 'agent' },
      get: vi.fn(function (this: { headers: { 'user-agent': string } }, name: string) {
        expect(name).toBe('user-agent');
        return this.headers['user-agent'];
      }),
    };
    expect(resolveAuthRequestContext(source)).toEqual({ requestIp: null, userAgent: 'agent' });
    expect(source.get).toHaveBeenCalledTimes(1);
  });

  it('carries the client kind header as sent and leaves it out when absent or repeated', () => {
    expect(AUTH_CLIENT_KIND_REQUEST_HEADER).toBe(AUTH_CLIENT_KIND_HEADER.toLowerCase());
    expect(
      resolveAuthRequestContext({
        headers: { 'user-agent': 'agent', [AUTH_CLIENT_KIND_REQUEST_HEADER]: 'MOBILE' },
      }),
    ).toEqual({ requestIp: null, userAgent: 'agent', clientKind: 'MOBILE' });
    expect(
      resolveAuthRequestContext({
        headers: { [AUTH_CLIENT_KIND_REQUEST_HEADER]: ['MOBILE', 'WEB'] },
      }),
    ).toEqual({ requestIp: null, userAgent: null });
  });

  it('reads the restricted session header only with its one accepted value', () => {
    expect(AUTH_RESTRICTED_SESSION_REQUEST_HEADER).toBe(
      AUTH_RESTRICTED_SESSION_HEADER.toLowerCase(),
    );
    const read = (value: string | string[]) =>
      resolveAuthRequestContext({
        headers: { [AUTH_RESTRICTED_SESSION_REQUEST_HEADER]: value },
      });

    expect(read('1')).toEqual({ requestIp: null, userAgent: null, acceptsRestrictedSession: true });
    for (const value of ['', '0', 'false', 'true', ['1', '1']]) {
      expect(read(value), JSON.stringify(value)).toEqual({ requestIp: null, userAgent: null });
    }
  });
});
