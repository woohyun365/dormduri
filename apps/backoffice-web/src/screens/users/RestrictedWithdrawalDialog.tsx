import { useState, type FormEvent } from 'react';
import type { RestrictedWithdrawalRequest } from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField, TextAreaField, TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';

type Ground = 'ticket' | 'email';

/**
 * The withdrawal of a member under a suspension or a ban (incident-enforcement.md IE-R8). The operator names what the
 * member asked with: the request sent signed in, or the address the member wrote from, which the API compares with the
 * account's and keeps nowhere.
 */
export function RestrictedWithdrawalDialog({
  pending,
  failure,
  onConfirm,
  onClose,
}: {
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onConfirm: (request: RestrictedWithdrawalRequest) => void;
  readonly onClose: () => void;
}) {
  const [ground, setGround] = useState<Ground>('ticket');
  const [asked, setAsked] = useState('');
  const [reason, setReason] = useState('');
  const ready = asked.trim() !== '' && reason.trim() !== '';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    const why = { reason: reason.trim() };
    onConfirm(
      ground === 'ticket' ? { ticketId: asked.trim(), ...why } : { email: asked.trim(), ...why },
    );
  }
  return (
    <Overlay
      id="restricted-withdrawal"
      variant="confirm"
      title="회원 탈퇴 실행"
      description="이용이 정지된 회원이 탈퇴를 요청했을 때만 씁니다. 회원이 직접 탈퇴한 것과 같게 처리하며 되돌릴 수 없습니다."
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
        <SelectField
          id="restricted-withdrawal-ground"
          label="요청을 받은 곳"
          disabled={pending}
          value={ground}
          onChange={(event) => {
            setGround(event.target.value as Ground);
            setAsked('');
          }}
        >
          <option value="ticket">로그인해서 보낸 문의</option>
          <option value="email">학교 email</option>
        </SelectField>
        {ground === 'ticket' ? (
          <TextField
            id="restricted-withdrawal-ticket"
            label="문의 id"
            hint="문의 화면에 있는 문의 id를 그대로 적으세요. 이 회원이 보낸 열린 탈퇴 요청이 아니면 실행하지 않습니다."
            autoComplete="off"
            required
            disabled={pending}
            value={asked}
            onChange={(event) => setAsked(event.target.value)}
          />
        ) : (
          <TextField
            id="restricted-withdrawal-email"
            label="요청 메일을 보낸 주소"
            hint="받은 메일의 보낸 사람 주소를 그대로 적으세요. 이 회원의 학교 email과 다르면 실행하지 않습니다."
            type="email"
            autoComplete="off"
            required
            disabled={pending}
            value={asked}
            onChange={(event) => setAsked(event.target.value)}
          />
        )}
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
          실행하기 전에 passkey로 다시 확인합니다. 시즌에 등록했으면 등록을 먼저 철회하고, 진행 중인
          매칭이 있으면 탈퇴하지 않습니다.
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
