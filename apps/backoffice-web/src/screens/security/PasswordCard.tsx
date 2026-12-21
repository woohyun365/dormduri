import type { FormEvent } from 'react';
import { NewPasswordFields } from '@/screens/credentials/NewPasswordFields';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';

/** My own password (OA-R13): the passkey confirmation stands in for the current password. */
export function PasswordCard({
  pending,
  onSubmit,
}: {
  readonly pending: boolean;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <Card id="security-password" title="비밀번호">
      <p className="text-body text-fg-description">
        passkey로 다시 확인한 뒤 바꿉니다. 바꾸면 이 접속을 뺀 내 다른 접속이 모두 끝납니다.
      </p>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-label="비밀번호 변경">
        <NewPasswordFields idPrefix="security" label="새 비밀번호" />
        <Button type="submit" disabled={pending} className="self-start">
          비밀번호 변경
        </Button>
      </form>
    </Card>
  );
}
