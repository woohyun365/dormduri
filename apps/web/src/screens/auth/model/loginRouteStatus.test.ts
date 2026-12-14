import { describe, expect, it } from 'vitest';
import { loginCopy } from './loginCopy';
import { mapLoginRouteStatus } from './loginRouteStatus';

describe('mapLoginRouteStatus', () => {
  it('tells a member who just reset the password to log in with the new one', () => {
    expect(mapLoginRouteStatus('success')).toEqual({
      variant: 'success',
      title: loginCopy.passwordResetComplete.title,
      message: loginCopy.passwordResetComplete.description,
    });
  });

  it('shows nothing for any other value', () => {
    expect(mapLoginRouteStatus(null)).toBeNull();
    expect(mapLoginRouteStatus('failed')).toBeNull();
  });
});
