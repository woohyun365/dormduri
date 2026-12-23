'use client';

import { useSessionEnd } from '@/client/session-end';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { SelectField } from '@/ui/fields';
import { PageHeader } from '@/ui/PageHeader';
import { PURPOSE_LABELS } from './member-labels';

/** A member's address without a purpose: the member is read, and the view recorded, only after the operator says why. */
export function MemberPurposeScreen({ userId }: { readonly userId: string }) {
  const ended = useSessionEnd() !== null;
  return (
    <>
      <PageHeader title="회원" meta="여는 목적을 먼저 고르세요." />
      <Card id="member-purpose" title="열람 목적">
        <form
          method="get"
          action={`/users/${userId}`}
          aria-label="열람 목적"
          className="flex flex-col gap-4"
        >
          <SelectField
            id="member-purpose-value"
            name="purpose"
            label="목적"
            required
            defaultValue=""
            disabled={ended}
          >
            <option value="" disabled>
              목적을 고르세요
            </option>
            {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <p className="text-caption text-fg-description">
            회원을 열면 목적과 함께 감사 기록에 남습니다.
          </p>
          <Button type="submit" className="self-start" disabled={ended}>
            회원 열기
          </Button>
        </form>
      </Card>
    </>
  );
}
