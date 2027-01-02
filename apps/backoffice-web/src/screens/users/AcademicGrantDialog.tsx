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
 * Opening one change of a member's own values (profile-model.md PM-R51, PM-R52, PM-R171), confirmed with a fixed reason. The member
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
      title="정보 변경 기회 열기"
      description="회원이 한 번 고칠 수 있게 합니다. 연 뒤에는 거둘 수 없습니다."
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
        aria-label="정보 변경 기회 열기"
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
          연 일은 감사 기록과 회원의 변경 이력에 남습니다.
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
