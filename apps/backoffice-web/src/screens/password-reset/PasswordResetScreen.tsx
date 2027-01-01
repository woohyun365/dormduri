'use client';

import { useState, type FormEvent } from 'react';
import { OPERATOR_PASSWORD_RESET_MINUTES } from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import {
  NewPasswordFields,
  PASSWORD_MISMATCH,
  typedPassword,
} from '@/screens/credentials/NewPasswordFields';
import { Button } from '@/ui/Button';
import { errorMessage } from '@/ui/error-messages';
import { TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { TextLink } from '@/ui/TextLink';

/**
 * A reset code sets a new password only (OA-R13): it opens no session, so the operator logs in again with the new
 * password and a passkey.
 */
export function PasswordResetScreen() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const newPassword = typedPassword(form);
    if (newPassword === null) {
      setError(PASSWORD_MISMATCH);
      return;
    }
    setPending(true);
    setError(null);
    const result = await postBff('/api/auth/password-reset', {
      code: String(form.get('code') ?? '').trim(),
      newPassword,
    });
    setPending(false);
    if (!result.ok) {
      setError(
        result.code === 'authentication_failed'
          ? '재설정 코드가 맞지 않거나 이미 쓰였거나 만료됐습니다.'
          : errorMessage(result.code),
      );
      return;
    }
    setDone(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-title-1 font-bold text-fg-neutral">비밀번호 재설정</h1>
      {done ? (
        <Notice tone="success" role="status">
          비밀번호를 바꿨습니다. 이 계정의 접속은 모두 끝났습니다. 새 비밀번호와 passkey로 다시
          로그인하세요.
        </Notice>
      ) : (
        <form
          onSubmit={(event) => void submit(event)}
          className="flex flex-col gap-4"
          aria-label="비밀번호 재설정"
        >
          <TextField
            id="password-reset-code"
            name="code"
            label="재설정 코드"
            hint={`owner에게 받은 1회용 코드입니다. 발급 뒤 ${OPERATOR_PASSWORD_RESET_MINUTES}분 안에 한 번만 쓸 수 있습니다.`}
            autoComplete="off"
            required
          />
          <NewPasswordFields idPrefix="password-reset" label="새 비밀번호" />
          <Button type="submit" disabled={pending} className="w-full">
            비밀번호 바꾸기
          </Button>
        </form>
      )}
      {error ? (
        <Notice tone="danger" role="alert">
          {error}
        </Notice>
      ) : null}
      <TextLink href="/login" className="self-start text-body">
        로그인으로 가기
      </TextLink>
    </div>
  );
}
