'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { parseDisplayIdentityNickname } from '@repo/account-contract';
import type {
  SignupNicknameValidationRequest,
  SignupNicknameValidationResponse,
} from '@repo/account-contract';
import { requestCopy } from '@/screens/auth';
import {
  INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE,
  signupCredentialsCopy,
  signupEmailCopy,
  type SignupNicknameValidationState,
} from '@/screens/auth/signup';

export type ValidateSignupNicknameAction = (
  data: SignupNicknameValidationRequest,
  signal?: AbortSignal,
) => Promise<SignupNicknameValidationResponse>;

interface UseSignupNicknameValidationInput {
  nickname: string;
  /** The signup was refused for this nickname, so the step opens with it rejected. */
  refused?: string;
  validateAction: ValidateSignupNicknameAction;
  onCanonicalNickname: (nickname: string) => void;
}

function toNicknameKey(nickname: string): string | null {
  const parsed = parseDisplayIdentityNickname(nickname);
  return parsed.ok ? parsed.normalized : null;
}

export function useSignupNicknameValidation({
  nickname,
  refused,
  validateAction,
  onCanonicalNickname,
}: UseSignupNicknameValidationInput) {
  const [state, setState] = useState<SignupNicknameValidationState>(() =>
    refused
      ? { status: 'rejected', nicknameKey: toNicknameKey(nickname), message: refused }
      : INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE,
  );
  const requestSequenceRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cancelPendingRequest = useCallback(() => {
    requestSequenceRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  useEffect(() => cancelPendingRequest, [cancelPendingRequest]);

  const invalidate = useCallback(
    (nextNickname: string) => {
      const nextKey = toNicknameKey(nextNickname);
      cancelPendingRequest();
      setState((previous) => {
        if (
          previous.status === 'available' &&
          nextKey !== null &&
          previous.nicknameKey === nextKey
        ) {
          return previous;
        }
        if (previous.status === 'available') {
          return {
            status: 'stale',
            message: signupCredentialsCopy.nicknameEdited,
          };
        }
        return INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE;
      });
    },
    [cancelPendingRequest],
  );

  const requireCurrentValidation = useCallback(() => {
    const parsed = parseDisplayIdentityNickname(nickname);
    if (!parsed.ok) {
      setState({
        status: 'rejected',
        nicknameKey: null,
        message: parsed.message,
      });
      return false;
    }
    if (state.status === 'available' && state.nicknameKey === parsed.normalized) {
      return true;
    }
    setState({
      status: 'stale',
      message: signupCredentialsCopy.nicknameUnchecked,
    });
    return false;
  }, [nickname, state]);

  const validate = useCallback(async () => {
    const parsed = parseDisplayIdentityNickname(nickname);
    if (!parsed.ok) {
      cancelPendingRequest();
      setState({ status: 'rejected', nicknameKey: null, message: parsed.message });
      return 'rejected' as const;
    }

    cancelPendingRequest();
    const requestSequence = requestSequenceRef.current;
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setState({ status: 'checking', nicknameKey: parsed.normalized });

    try {
      const response = await validateAction({ nickname: parsed.value }, abortController.signal);
      if (requestSequence !== requestSequenceRef.current || abortController.signal.aborted) {
        return 'stale' as const;
      }

      if (response.success) {
        const validated = parseDisplayIdentityNickname(response.nickname);
        if (!validated.ok) {
          setState({
            status: 'unavailable',
            nicknameKey: parsed.normalized,
            message: requestCopy.retryLater,
          });
          return 'unavailable' as const;
        }
        onCanonicalNickname(validated.value);
        setState({
          status: 'available',
          nicknameKey: validated.normalized,
          message: signupCredentialsCopy.nicknameAvailable,
        });
        return 'available' as const;
      }

      if (response.code === 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED') {
        setState({
          status: 'expired',
          nicknameKey: parsed.normalized,
          message: signupEmailCopy.proofExpired.detail,
        });
        return 'expired' as const;
      }

      const fieldError = response.fieldErrors?.nickname;
      if (fieldError) {
        setState({
          status: 'rejected',
          nicknameKey: parsed.normalized,
          message: fieldError,
        });
        return 'rejected' as const;
      }

      setState({
        status: 'unavailable',
        nicknameKey: parsed.normalized,
        message: response.error || requestCopy.retryLater,
      });
      return 'unavailable' as const;
    } catch (error) {
      if (
        requestSequence !== requestSequenceRef.current ||
        abortController.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return 'stale' as const;
      }
      setState({
        status: 'unavailable',
        nicknameKey: parsed.normalized,
        message: requestCopy.network,
      });
      return 'unavailable' as const;
    } finally {
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
    }
  }, [cancelPendingRequest, nickname, onCanonicalNickname, validateAction]);

  return {
    state,
    invalidate,
    requireCurrentValidation,
    validate,
  };
}
