import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import {
  AllowPendingReconsent,
  AllowRestrictedAccount,
  AllowSyntheticAccount,
  OptionalAuth,
  Public,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedRequest } from '#platform/security/access/auth-actor-context.types.js';
import { AuthenticatedUserGuard } from './authenticated-user.guard.js';

class GuardFixtureController {
  @Public()
  publicRoute(this: void) {
    return 'public';
  }

  @OptionalAuth()
  optionalRoute(this: void) {
    return 'optional';
  }

  protectedRoute(this: void) {
    return 'protected';
  }

  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  updateSelfRoute(this: void) {
    return 'capability';
  }

  currentUserRoute(this: void, @CurrentUser() _authUser: unknown) {
    return 'current-user';
  }

  @AllowPendingReconsent()
  reconsentAllowedRoute(this: void) {
    return 'reconsent-allowed';
  }

  @OptionalAuth()
  @AllowPendingReconsent()
  optionalReconsentAllowedRoute(this: void) {
    return 'optional-reconsent-allowed';
  }

  @AllowRestrictedAccount()
  restrictedAllowedRoute(this: void) {
    return 'restricted-allowed';
  }

  @OptionalAuth()
  @AllowRestrictedAccount()
  optionalRestrictedAllowedRoute(this: void) {
    return 'optional-restricted-allowed';
  }

  @AllowSyntheticAccount()
  syntheticAllowedRoute(this: void) {
    return 'synthetic-allowed';
  }

  @AllowSyntheticAccount()
  @AllowPendingReconsent()
  syntheticReconsentAllowedRoute(this: void) {
    return 'synthetic-reconsent-allowed';
  }
}

@AllowSyntheticAccount()
class SyntheticAllowedFixtureController {
  classAllowedRoute(this: void) {
    return 'class-synthetic-allowed';
  }
}

@RequireCapability()
@AllowPendingReconsent()
class ReconsentAllowedFixtureController {
  classAllowedRoute(this: void) {
    return 'class-allowed';
  }
}

@Public()
class PublicByDefaultFixtureController {
  publicRoute(this: void) {
    return 'class-public';
  }

  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  capabilityRoute(this: void) {
    return 'capability';
  }
}

function makePublicByDefaultExecutionContext(
  handlerName: keyof PublicByDefaultFixtureController,
  request: Partial<AuthenticatedRequest> = {},
): ExecutionContext {
  const httpRequest = request as AuthenticatedRequest;
  httpRequest.headers ??= {};

  return {
    getClass: () => PublicByDefaultFixtureController,
    getHandler: () => PublicByDefaultFixtureController.prototype[handlerName],
    switchToHttp: () => ({
      getRequest: () => httpRequest,
    }),
  } as unknown as ExecutionContext;
}

function makeExecutionContext(
  handlerName: keyof GuardFixtureController,
  request: Partial<AuthenticatedRequest> = {},
): ExecutionContext {
  const httpRequest = request as AuthenticatedRequest;
  httpRequest.headers ??= {};

  return {
    getClass: () => GuardFixtureController,
    getHandler: () => GuardFixtureController.prototype[handlerName],
    switchToHttp: () => ({
      getRequest: () => httpRequest,
    }),
  } as unknown as ExecutionContext;
}

describe('AuthenticatedUserGuard access metadata', () => {
  const authSessionService = {
    resolveCurrentUserContext: vi.fn(),
    confirmRenewal: vi.fn(),
  };
  const guard = new AuthenticatedUserGuard(authSessionService as never, new Reflector());

  const actorContext = {
    id: 'user-1',
    actorType: 'USER' as const,
    actorId: 'user-1',
    sessionId: 'session-1',
    gender: 'M' as const,
    campus: 'CHUNCHEON' as const,
    accountKind: 'MEMBER' as const,
    capabilities: [
      AUTH_CAPABILITIES.USER_READ_SELF,
      AUTH_CAPABILITIES.USER_UPDATE_SELF,
      AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF,
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('@Public route는 auth resolution 없이 통과한다', async () => {
    await expect(guard.canActivate(makeExecutionContext('publicRoute'))).resolves.toBe(true);

    expect(authSessionService.resolveCurrentUserContext).not.toHaveBeenCalled();
  });

  it('@OptionalAuth route는 토큰이 없으면 nullable actor context로 통과한다', async () => {
    const request = { headers: {} };

    await expect(guard.canActivate(makeExecutionContext('optionalRoute', request))).resolves.toBe(
      true,
    );

    expect(request).not.toHaveProperty('authUser');
    expect(authSessionService.resolveCurrentUserContext).not.toHaveBeenCalled();
  });

  it('@OptionalAuth route는 토큰이 있으면 opaque session resolve 결과를 actor context로 사용한다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue(actorContext);
    const request = { headers: { authorization: 'Bearer opaque-token' } };

    await expect(guard.canActivate(makeExecutionContext('optionalRoute', request))).resolves.toBe(
      true,
    );

    expect(authSessionService.resolveCurrentUserContext).toHaveBeenCalledWith('opaque-token');
    expect(request).toHaveProperty('authUser', actorContext);
  });

  it('@OptionalAuth route는 토큰 resolve가 실패해도 nullable actor context로 통과한다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue(null);
    const request = { headers: { authorization: 'Bearer old-or-expired-token' } };

    await expect(guard.canActivate(makeExecutionContext('optionalRoute', request))).resolves.toBe(
      true,
    );

    expect(authSessionService.resolveCurrentUserContext).toHaveBeenCalledWith(
      'old-or-expired-token',
    );
    expect(request).not.toHaveProperty('authUser');
  });

  it('protected route는 missing/invalid actor context를 fail-closed 처리한다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue(null);

    await expect(
      guard.canActivate(
        makeExecutionContext('protectedRoute', {
          headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature' },
        }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('@RequireCapability route는 missing capability를 fail-closed 처리한다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue({
      ...actorContext,
      capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
    });

    await expect(
      guard.canActivate(
        makeExecutionContext('updateSelfRoute', {
          headers: { authorization: 'Bearer opaque-token' },
        }),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('@RequireCapability route는 required capability가 있으면 actor context를 request에 고정한다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue(actorContext);
    const request = { headers: { authorization: 'Bearer opaque-token' } };

    await expect(guard.canActivate(makeExecutionContext('updateSelfRoute', request))).resolves.toBe(
      true,
    );

    expect(request).toHaveProperty('authUser', actorContext);
  });

  it('class-level @Public controller의 표시 없는 route는 auth resolution 없이 통과한다', async () => {
    await expect(
      guard.canActivate(makePublicByDefaultExecutionContext('publicRoute')),
    ).resolves.toBe(true);

    expect(authSessionService.resolveCurrentUserContext).not.toHaveBeenCalled();
  });

  it('class-level @Public controller에서도 method-level capability route는 protected로 override된다', async () => {
    authSessionService.resolveCurrentUserContext.mockResolvedValue({
      ...actorContext,
      capabilities: [AUTH_CAPABILITIES.USER_READ_SELF],
    });
    const request = { headers: { authorization: 'Bearer capability-token' } };

    await expect(
      guard.canActivate(makePublicByDefaultExecutionContext('capabilityRoute', request)),
    ).resolves.toBe(true);

    expect(authSessionService.resolveCurrentUserContext).toHaveBeenCalledWith('capability-token');
    expect(request).toHaveProperty(
      'authUser',
      expect.objectContaining({ capabilities: [AUTH_CAPABILITIES.USER_READ_SELF] }),
    );
  });

  describe('first use of renewed tokens', () => {
    const renewed = { ...actorContext, renewalUnconfirmed: true as const };
    const withToken = () => ({ headers: { authorization: 'Bearer renewed-token' } });

    it('is recorded when a route that needs a sign-in is called', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(renewed);

      await expect(
        guard.canActivate(makeExecutionContext('protectedRoute', withToken())),
      ).resolves.toBe(true);

      expect(authSessionService.confirmRenewal).toHaveBeenCalledExactlyOnceWith('renewed-token');
    });

    it('is recorded also when that route refuses the member', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue({
        ...renewed,
        reconsentRequired: true,
      });

      await expect(
        guard.canActivate(makeExecutionContext('protectedRoute', withToken())),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(authSessionService.confirmRenewal).toHaveBeenCalledExactlyOnceWith('renewed-token');
    });

    it('is not recorded by an optional route', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(renewed);

      await expect(
        guard.canActivate(makeExecutionContext('optionalRoute', withToken())),
      ).resolves.toBe(true);

      expect(authSessionService.confirmRenewal).not.toHaveBeenCalled();
    });

    it('is not recorded again once the renewal is confirmed', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(actorContext);

      await expect(
        guard.canActivate(makeExecutionContext('protectedRoute', withToken())),
      ).resolves.toBe(true);

      expect(authSessionService.confirmRenewal).not.toHaveBeenCalled();
    });
  });

  describe('reconsent gate', () => {
    const pending = { ...actorContext, reconsentRequired: true };
    const withToken = () => ({ headers: { authorization: 'Bearer opaque-token' } });

    async function refusal(promise: Promise<boolean>) {
      const error: unknown = await promise.then(
        () => null,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      return (error as ForbiddenException).getResponse();
    }

    it('refuses a member who owes reconsent on a route without the reconsent mark', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(pending);

      for (const handler of ['protectedRoute', 'updateSelfRoute', 'optionalRoute'] as const) {
        const request = withToken();
        await expect(
          refusal(guard.canActivate(makeExecutionContext(handler, request))),
        ).resolves.toMatchObject({ code: 'AUTH_RECONSENT_REQUIRED' });
        expect(request).not.toHaveProperty('authUser');
      }
    });

    it('lets that member through the routes marked for reconsent, on the handler or the class', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(pending);

      for (const handler of ['reconsentAllowedRoute', 'optionalReconsentAllowedRoute'] as const) {
        const request = withToken();
        await expect(guard.canActivate(makeExecutionContext(handler, request))).resolves.toBe(true);
        expect(request).toHaveProperty('authUser', pending);
      }
      const classRequest = withToken() as AuthenticatedRequest;
      await expect(
        guard.canActivate({
          getClass: () => ReconsentAllowedFixtureController,
          getHandler: () => ReconsentAllowedFixtureController.prototype.classAllowedRoute,
          switchToHttp: () => ({ getRequest: () => classRequest }),
        } as unknown as ExecutionContext),
      ).resolves.toBe(true);
    });

    it('lets a member who owes nothing through every route and leaves public routes outside the gate', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue({
        ...actorContext,
        reconsentRequired: false,
      });
      await expect(
        guard.canActivate(makeExecutionContext('protectedRoute', withToken())),
      ).resolves.toBe(true);

      authSessionService.resolveCurrentUserContext.mockResolvedValue(pending);
      await expect(
        guard.canActivate(makeExecutionContext('publicRoute', withToken())),
      ).resolves.toBe(true);
      expect(authSessionService.resolveCurrentUserContext).toHaveBeenCalledTimes(1);
    });
  });

  describe('restricted account gate', () => {
    const restricted = { ...actorContext, reconsentRequired: false, restriction: 'SUSPENDED' };
    const withToken = () => ({ headers: { authorization: 'Bearer opaque-token' } });

    async function refusalCode(handler: keyof GuardFixtureController, request = withToken()) {
      const error: unknown = await guard.canActivate(makeExecutionContext(handler, request)).then(
        () => null,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(request).not.toHaveProperty('authUser');
      return ((error as ForbiddenException).getResponse() as { code: string }).code;
    }

    it.each(['SUSPENDED', 'BANNED'])(
      'refuses a %s member on every session route without the mark, optional ones included',
      async (restriction) => {
        authSessionService.resolveCurrentUserContext.mockResolvedValue({
          ...restricted,
          restriction,
        });

        for (const handler of [
          'protectedRoute',
          'updateSelfRoute',
          'optionalRoute',
          'reconsentAllowedRoute',
        ] as const) {
          await expect(refusalCode(handler), handler).resolves.toBe('AUTH_ACCOUNT_RESTRICTED');
        }
      },
    );

    it('lets that member through the marked routes, before the reconsent gate is asked', async () => {
      const owing = { ...restricted, reconsentRequired: true };
      authSessionService.resolveCurrentUserContext.mockResolvedValue(owing);

      for (const handler of ['restrictedAllowedRoute', 'optionalRestrictedAllowedRoute'] as const) {
        const request = withToken();
        await expect(guard.canActivate(makeExecutionContext(handler, request))).resolves.toBe(true);
        expect(request).toHaveProperty('authUser', owing);
      }
      await expect(refusalCode('protectedRoute')).resolves.toBe('AUTH_ACCOUNT_RESTRICTED');

      // The mark opens nothing for a member who only owes reconsent.
      authSessionService.resolveCurrentUserContext.mockResolvedValue({
        ...actorContext,
        reconsentRequired: true,
      });
      await expect(refusalCode('restrictedAllowedRoute')).resolves.toBe('AUTH_RECONSENT_REQUIRED');
    });

    it('refuses a synthetic account as synthetic first, whatever its state', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue({
        ...restricted,
        accountKind: 'SYNTHETIC_UNATTENDED',
      });

      for (const handler of ['restrictedAllowedRoute', 'protectedRoute'] as const) {
        await expect(refusalCode(handler), handler).resolves.toBe(
          'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
        );
      }
      await expect(refusalCode('syntheticAllowedRoute')).resolves.toBe('AUTH_ACCOUNT_RESTRICTED');
    });
  });

  describe('synthetic account gate', () => {
    const withToken = () => ({ headers: { authorization: 'Bearer opaque-token' } });

    async function refusal(promise: Promise<boolean>) {
      const error: unknown = await promise.then(
        () => null,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(ForbiddenException);
      return (error as ForbiddenException).getResponse();
    }

    it.each(['SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK'] as const)(
      'refuses a %s account on routes without the synthetic mark',
      async (accountKind) => {
        authSessionService.resolveCurrentUserContext.mockResolvedValue({
          ...actorContext,
          accountKind,
        });

        for (const handler of ['protectedRoute', 'updateSelfRoute', 'optionalRoute'] as const) {
          const request = withToken();
          await expect(
            refusal(guard.canActivate(makeExecutionContext(handler, request))),
          ).resolves.toMatchObject({ code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' });
          expect(request).not.toHaveProperty('authUser');
        }
      },
    );

    it('refuses an actor whose account kind is missing, so the gate fails closed', async () => {
      const withoutKind: Partial<typeof actorContext> = { ...actorContext };
      delete withoutKind.accountKind;
      authSessionService.resolveCurrentUserContext.mockResolvedValue(withoutKind);

      await expect(
        refusal(guard.canActivate(makeExecutionContext('protectedRoute', withToken()))),
      ).resolves.toMatchObject({ code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' });
    });

    it('lets a synthetic account through the routes marked on the handler or the class', async () => {
      const synthetic = { ...actorContext, accountKind: 'SYNTHETIC_OWNER_CHECK' as const };
      authSessionService.resolveCurrentUserContext.mockResolvedValue(synthetic);

      const request = withToken();
      await expect(
        guard.canActivate(makeExecutionContext('syntheticAllowedRoute', request)),
      ).resolves.toBe(true);
      expect(request).toHaveProperty('authUser', synthetic);

      const classRequest = withToken() as AuthenticatedRequest;
      await expect(
        guard.canActivate({
          getClass: () => SyntheticAllowedFixtureController,
          getHandler: () => SyntheticAllowedFixtureController.prototype.classAllowedRoute,
          switchToHttp: () => ({ getRequest: () => classRequest }),
        } as unknown as ExecutionContext),
      ).resolves.toBe(true);
    });

    it('checks the synthetic mark before the reconsent gate and keeps the reconsent gate on marked routes', async () => {
      const pendingSynthetic = {
        ...actorContext,
        accountKind: 'SYNTHETIC_UNATTENDED' as const,
        reconsentRequired: true,
      };
      authSessionService.resolveCurrentUserContext.mockResolvedValue(pendingSynthetic);

      await expect(
        refusal(guard.canActivate(makeExecutionContext('reconsentAllowedRoute', withToken()))),
      ).resolves.toMatchObject({ code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' });
      await expect(
        refusal(guard.canActivate(makeExecutionContext('syntheticAllowedRoute', withToken()))),
      ).resolves.toMatchObject({ code: 'AUTH_RECONSENT_REQUIRED' });
      await expect(
        guard.canActivate(makeExecutionContext('syntheticReconsentAllowedRoute', withToken())),
      ).resolves.toBe(true);
    });

    it('lets a member through routes with or without the synthetic mark', async () => {
      authSessionService.resolveCurrentUserContext.mockResolvedValue(actorContext);

      for (const handler of ['protectedRoute', 'syntheticAllowedRoute'] as const) {
        await expect(guard.canActivate(makeExecutionContext(handler, withToken()))).resolves.toBe(
          true,
        );
      }
    });
  });
});
