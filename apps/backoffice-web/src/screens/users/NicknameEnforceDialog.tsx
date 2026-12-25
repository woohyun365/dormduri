import type { FormEvent } from 'react';
import { nicknameEnforceRequestSchema, type NicknameEnforceRequest } from '@repo/shared/backoffice';
import { REASON_LABELS } from '@/screens/measures/measure-labels';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { NICKNAME_ENFORCE_REASON_LABELS } from './member-labels';

/**
 * Replacing a member's nickname with a temporary one (community-safety.md 닉네임 제재 특칙), confirmed with what it breaks
 * and how the operator came to it. The service makes the temporary nickname.
 */
export function NicknameEnforceDialog({
  nickname,
  pending,
  failure,
  onEnforce,
  onClose,
}: {
  /** The nickname on the screen; the service replaces no other one. */
  readonly nickname: string;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onEnforce: (request: NicknameEnforceRequest) => void;
  readonly onClose: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    onEnforce(nicknameEnforceRequestSchema.parse({ ...form, expectedNickname: nickname }));
  }
  return (
    <Overlay
      id="nickname-enforce"
      variant="confirm"
      title="임시 닉네임으로 바꾸기"
      description="시즌 프로필과 매칭 기록의 닉네임도 함께 바뀌고, 회원에게 알림이 갑니다."
      onClose={onClose}
      busy={pending}
      footer={
        <Button type="submit" form="nickname-enforce-form" tone="danger" disabled={pending}>
          {pending ? '바꾸는 중' : '닉네임 바꾸기'}
        </Button>
      }
    >
      <form
        id="nickname-enforce-form"
        aria-label="임시 닉네임으로 바꾸기"
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <p className="text-body text-fg-neutral">
          지금 닉네임: <strong className="wrap-anywhere">{nickname}</strong>
        </p>
        <SelectField
          id="nickname-enforce-category"
          name="category"
          label="사유 분류"
          hint="회원에게 보입니다."
          required
          defaultValue=""
        >
          <option value="" disabled>
            사유를 고르세요
          </option>
          {Object.entries(REASON_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="nickname-enforce-reason"
          name="reason"
          label="바꾸는 이유"
          hint="회원에게 보이지 않습니다."
          required
          defaultValue=""
        >
          <option value="" disabled>
            이유를 고르세요
          </option>
          {Object.entries(NICKNAME_ENFORCE_REASON_LABELS).map(([value, label]) => (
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
