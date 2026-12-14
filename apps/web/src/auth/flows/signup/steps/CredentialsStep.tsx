'use client';

import { useCallback, useState } from 'react';
import { validatePasswordStructure } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useFocusRequests } from '@/auth/hooks';
import { validatePasswordConfirm } from '@/screens/ui/model/passwordConfirm';
import { SignupCredentialsStep, type SignupCredentialsField } from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';
import { useSignupNicknameValidation } from '../hooks/useSignupNicknameValidation';

// Step 3: the nickname has to be checked and the password has to pass before the next step. A signup refused for either
// opens this step with the reason at its field.
export function CredentialsStep({ flow }: { flow: SignupFlow }) {
  const { state, email, account, changeAccount } = flow;
  const refused = state.failure?.kind === 'field_error' ? state.failure.fieldErrors : {};
  const [errors, setErrors] = useState({ password: refused.password ?? '', passwordConfirm: '' });
  const { focus, askFocus } = useFocusRequests<SignupCredentialsField>(
    refused.nickname ? 'nickname' : refused.password ? 'password' : null,
  );
  const onCanonicalNickname = useCallback(
    (nickname: string) => {
      if (nickname !== account.nickname) changeAccount({ nickname });
    },
    [account.nickname, changeAccount],
  );
  const nickname = useSignupNicknameValidation({
    nickname: account.nickname,
    refused: refused.nickname,
    validateAction: authApi.validateSignupNickname,
    onCanonicalNickname,
  });

  const checkNickname = async () => {
    const result = await nickname.validate();
    if (result === 'expired') flow.expireEmailProof();
    else if (result === 'rejected') askFocus('nickname');
  };

  const goNext = () => {
    const next = {
      password: validatePasswordStructure(account.password, email),
      passwordConfirm: validatePasswordConfirm(account.password, account.passwordConfirm),
    };
    setErrors(next);
    if (!nickname.requireCurrentValidation()) askFocus('nickname');
    else if (next.password) askFocus('password');
    else if (next.passwordConfirm) askFocus('passwordConfirm');
    else flow.goNext();
  };

  return (
    <SignupCredentialsStep
      email={email}
      values={account}
      nickname={nickname.state}
      errors={{
        nickname:
          nickname.state.status === 'rejected' || nickname.state.status === 'stale'
            ? nickname.state.message
            : undefined,
        password: errors.password || undefined,
        passwordConfirm: errors.passwordConfirm || undefined,
      }}
      focus={focus}
      onChange={(field, value) => {
        if (field === 'nickname') nickname.invalidate(value);
        else setErrors((current) => ({ ...current, [field]: '' }));
        changeAccount({ [field]: value });
      }}
      onNicknameCheck={() => void checkNickname()}
      onNext={goNext}
      onBack={flow.goBack}
      arrived={state.hasMoved}
    />
  );
}
