import { useState, type FormEvent } from 'react';
import type { BackofficeMailedAppealRequest, MemberMeasure } from '@repo/shared/backoffice';
import { SUPPORT_SUBJECT_MAX_LENGTH } from '@repo/shared/support';
import { Button } from '@/ui/Button';
import { TextAreaField, TextField } from '@/ui/fields';
import { formatKstShort } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { measureName } from './measure-labels';

export type MailedAppeal = Pick<BackofficeMailedAppealRequest, 'email' | 'subject' | 'body'>;

/**
 * An appeal the member sent by mail (incident-enforcement.md IE-R9). The operator types the address it came from; the API
 * compares it with the account's and keeps it nowhere.
 */
export function MailedAppealDrawer({
  measure,
  pending,
  failure,
  onSubmit,
  onClose,
}: {
  readonly measure: MemberMeasure;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onSubmit: (appeal: MailedAppeal) => void;
  readonly onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const appeal = { email: email.trim(), subject: subject.trim(), body: body.trim() };
  const ready = Object.values(appeal).every((text) => text !== '');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready) onSubmit(appeal);
  }
  return (
    <Overlay
      id="mailed-appeal"
      title="메일 이의 적기"
      description={`${measureName(measure)} · ${formatKstShort(measure.startsAt)}`}
      busy={pending}
      onClose={onClose}
      footer={
        <Button type="submit" form="mailed-appeal-form" disabled={pending || !ready}>
          {pending ? '접수하는 중' : '이의 접수하기'}
        </Button>
      }
    >
      <form
        id="mailed-appeal-form"
        aria-label="메일 이의 적기"
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <TextField
          id="mailed-appeal-email"
          label="메일을 보낸 주소"
          hint="받은 메일의 보낸 사람 주소를 적으세요."
          type="email"
          autoComplete="off"
          required
          disabled={pending}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          id="mailed-appeal-subject"
          label="제목"
          hint={`${subject.length} / ${SUPPORT_SUBJECT_MAX_LENGTH}자`}
          required
          disabled={pending}
          maxLength={SUPPORT_SUBJECT_MAX_LENGTH}
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
        />
        <TextAreaField
          id="mailed-appeal-body"
          label="내용"
          hint="회원이 보낸 글을 그대로 옮기세요. 회원에게도 보입니다."
          required
          disabled={pending}
          rows={10}
          maxLength={4_000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
