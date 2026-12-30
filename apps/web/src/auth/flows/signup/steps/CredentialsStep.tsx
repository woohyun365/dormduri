'use client';

import { useCallback, useState } from 'react';
import { validatePasswordStructure } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useFocusRequests } from '@/auth/hooks';
import { validatePasswordConfirm } from '@/screens/ui/model/passwordConfirm';
import {
  SignupNicknameStep,
  SignupPasswordStep,
  type NewPasswordField,
  type QuestionSide,
} from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';
import { useSignupNicknameValidation } from '../hooks/useSignupNicknameValidation';

/** Why a signup was refused for a field of this step; the step opens on that field's question. */
function refusedFields(flow: SignupFlow) {
  const { failure } = flow.state;
  return failure?.kind === 'field_error' ? failure.fieldErrors : {};
}

// Step 3, two questions: the nickname, then the password. A member who comes back from the next step comes back to the
// password, the question just before it.
export function CredentialsStep({ flow }: { flow: SignupFlow }) {
  const [place, setPlace] = useState<{ asks: 'nickname' | 'password'; from: QuestionSide }>(() => {
    const refused = refusedFields(flow);
    const back = refused.password || flow.arrivedFrom === 'back';
    return { asks: !refused.nickname && back ? 'password' : 'nickname', from: flow.arrivedFrom };
  });
  return place.asks === 'nickname' ? (
    <Nickname
      flow={flow}
      from={place.from}
      onNext={() => setPlace({ asks: 'password', from: 'next' })}
    />
  ) : (
    <Password
      flow={flow}
      from={place.from}
      onBack={() => setPlace({ asks: 'nickname', from: 'back' })}
    />
  );
}

// Going on asks the service whether the nickname is free, once for a nickname, and moves with that answer only.
function Nickname({
  flow,
  from,
  onNext,
}: {
  flow: SignupFlow;
  from: QuestionSide;
  onNext: () => void;
}) {
  const { account, changeAccount, checkedNickname, keepCheckedNickname } = flow;
  const [refused] = useState(() => refusedFields(flow).nickname);
  const { focus, askFocus } = useFocusRequests<'nickname'>(refused ? 'nickname' : null);
  const onCanonicalNickname = useCallback(
    (nickname: string) => {
      keepCheckedNickname(nickname);
      if (nickname !== account.nickname) changeAccount({ nickname });
    },
    [account.nickname, changeAccount, keepCheckedNickname],
  );
  const nickname = useSignupNicknameValidation({
    nickname: account.nickname,
    refused,
    checked: checkedNickname,
    validateAction: authApi.validateSignupNickname,
    onCanonicalNickname,
  });

  const goNext = async () => {
    const passed = nickname.state.status === 'available';
    if (!passed) keepCheckedNickname(null);
    const result = passed ? 'available' : await nickname.validate();
    if (result === 'available') onNext();
    else if (result === 'expired') flow.expireEmailProof();
    else if (result === 'rejected') askFocus('nickname');
  };

  return (
    <SignupNicknameStep
      nickname={account.nickname}
      check={nickname.state}
      focus={focus}
      onChange={(value) => {
        nickname.invalidate(value);
        changeAccount({ nickname: value });
      }}
      onNext={() => void goNext()}
      onBack={flow.goBack}
      from={from}
    />
  );
}

function Password({
  flow,
  from,
  onBack,
}: {
  flow: SignupFlow;
  from: QuestionSide;
  onBack: () => void;
}) {
  const { email, account, changeAccount } = flow;
  const [errors, setErrors] = useState(() => ({
    password: refusedFields(flow).password ?? '',
    passwordConfirm: '',
  }));
  const { focus, askFocus } = useFocusRequests<NewPasswordField>(
    errors.password ? 'password' : null,
  );

  const goNext = () => {
    const next = {
      password: validatePasswordStructure(account.password, email),
      passwordConfirm: validatePasswordConfirm(account.password, account.passwordConfirm),
    };
    setErrors(next);
    if (next.password) askFocus('password');
    else if (next.passwordConfirm) askFocus('passwordConfirm');
    else flow.goNext();
  };

  return (
    <SignupPasswordStep
      email={email}
      values={account}
      errors={{
        password: errors.password || undefined,
        passwordConfirm: errors.passwordConfirm || undefined,
      }}
      focus={focus}
      onChange={(field, value) => {
        setErrors((current) => ({ ...current, [field]: '' }));
        changeAccount({ [field]: value });
      }}
      onNext={goNext}
      onBack={onBack}
      from={from}
    />
  );
}
