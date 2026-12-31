import { useState, type FormEvent } from 'react';
import { Button } from '@/ui/Button';
import { TextAreaField, TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';

export const WITHDRAWAL_REQUESTED = '탈퇴를 요청했습니다. 보통 15분 안에 처리합니다.';

interface RestrictedWithdrawalDialogProps {
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onClose: () => void;
}

/**
 * The withdrawal of a member under a suspension or a ban (incident-enforcement.md IE-R8). A request the member sent signed
 * in is run from its inquiry, so nothing more names it. For one that came by email the operator writes the address it came
 * from, which the API compares with the account's and keeps nowhere.
 */
export function RestrictedWithdrawalDialog({
  pending,
  failure,
  onClose,
  ...asked
}: RestrictedWithdrawalDialogProps &
  (
    | { readonly by: 'inquiry'; readonly onConfirm: (reason: string) => void }
    | { readonly by: 'email'; readonly onConfirm: (reason: string, email: string) => void }
  )) {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const ready = reason.trim() !== '' && (asked.by === 'inquiry' || email.trim() !== '');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready) asked.onConfirm(reason.trim(), email.trim());
  }
  return (
    <Overlay
      id="restricted-withdrawal"
      variant="confirm"
      title="회원 탈퇴 실행"
      description="탈퇴를 요청한 회원만 실행하세요. 되돌릴 수 없습니다."
      busy={pending}
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form="restricted-withdrawal-form"
          tone="danger-solid"
          disabled={pending || !ready}
        >
          {pending ? '요청하는 중' : '탈퇴 실행'}
        </Button>
      }
    >
      <form
        id="restricted-withdrawal-form"
        aria-label="회원 탈퇴 실행"
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        {asked.by === 'email' ? (
          <TextField
            id="restricted-withdrawal-email"
            label="요청 메일을 보낸 주소"
            hint="받은 메일의 보낸 사람 주소를 적으세요."
            type="email"
            autoComplete="off"
            required
            disabled={pending}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        ) : null}
        <TextAreaField
          id="restricted-withdrawal-reason"
          label="이유(필수)"
          hint="언제 받은 요청인지 적으세요. 주소와 회원의 개인정보는 쓰지 마세요."
          required
          disabled={pending}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <p className="text-caption text-fg-description">
          진행 중인 매칭이 있으면 탈퇴하지 않습니다.
        </p>
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
