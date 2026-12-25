import type { FormEvent } from 'react';
import {
  backofficeAcademicGrantRequestSchema,
  type BackofficeAcademicGrantRequest,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { ACADEMIC_GRANT_KIND_LABELS, ACADEMIC_GRANT_REASON_LABELS } from './member-labels';

/**
 * Opening one academic change of a member (profile-model.md PM-R51, PM-R52), confirmed with a fixed reason. The member
 * makes the change; the operator neither sees nor sets the value.
 */
export function AcademicGrantDialog({
  pending,
  failure,
  onGrant,
  onClose,
}: {
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onGrant: (grant: BackofficeAcademicGrantRequest) => void;
  readonly onClose: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    onGrant(backofficeAcademicGrantRequestSchema.parse(form));
  }
  return (
    <Overlay
      id="academic-grant"
      variant="confirm"
      title="학업 변경 기회 열기"
      description="회원이 고른 항목을 한 번 고칠 수 있게 합니다. 운영자는 값을 보거나 정하지 않고, 연 기회는 거둘 수 없습니다. 시즌 등록으로 잠긴 동안에는 회원이 쓰지 못합니다."
      onClose={onClose}
      busy={pending}
      footer={
        <Button type="submit" form="academic-grant-form" disabled={pending}>
          {pending ? '여는 중' : '기회 열기'}
        </Button>
      }
    >
      <form
        id="academic-grant-form"
        aria-label="학업 변경 기회 열기"
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <SelectField
          id="academic-grant-kind"
          name="kind"
          label="무엇을 고치게 할지"
          required
          defaultValue=""
        >
          <option value="" disabled>
            항목을 고르세요
          </option>
          {Object.entries(ACADEMIC_GRANT_KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField id="academic-grant-reason" name="reason" label="사유" required defaultValue="">
          <option value="" disabled>
            사유를 고르세요
          </option>
          {Object.entries(ACADEMIC_GRANT_REASON_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <p className="text-caption text-fg-description">
          열기 전에 passkey로 다시 확인합니다. 연 일은 감사 기록과 회원의 변경 이력에 남습니다.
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
