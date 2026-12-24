import type { FormEvent } from 'react';
import type { BackofficeUserSessionEndReason } from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { SESSION_END_REASON_LABELS } from './member-labels';

/** Ending every session of a member, confirmed in a centered dialog with a fixed reason (operator-access.md OA-R7). */
export function EndSessionsDialog({
  pending,
  failure,
  onEnd,
  onClose,
}: {
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onEnd: (reason: BackofficeUserSessionEndReason) => void;
  readonly onClose: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    onEnd(reason as BackofficeUserSessionEndReason);
  }
  return (
    <Overlay
      id="end-sessions"
      variant="confirm"
      title="모든 접속 끝내기"
      description="이 회원이 로그인해 둔 모든 기기에서 접속이 끝납니다. 계정 상태는 그대로라 회원은 다시 로그인할 수 있습니다."
      onClose={onClose}
      busy={pending}
      footer={
        <Button type="submit" form="end-sessions-form" tone="danger-solid" disabled={pending}>
          {pending ? '끝내는 중' : '모든 접속 끝내기'}
        </Button>
      }
    >
      <form id="end-sessions-form" aria-label="모든 접속 끝내기" onSubmit={submit}>
        <SelectField id="end-sessions-reason" name="reason" label="사유" required defaultValue="">
          <option value="" disabled>
            사유를 고르세요
          </option>
          {Object.entries(SESSION_END_REASON_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
