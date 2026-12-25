import { useState, type FormEvent } from 'react';
import type { MemberMeasure } from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { TextAreaField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { SANCTION_LABELS, TEXT_LABELS } from './measure-labels';

/** Lifting a measure or giving a hidden text back, confirmed with a reason (incident-enforcement.md IE-R7). */
export function CloseMeasureDialog({
  measure,
  withdrawn,
  pending,
  failure,
  onConfirm,
  onClose,
}: {
  readonly measure: MemberMeasure;
  readonly withdrawn: boolean;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onConfirm: (reason: string) => void;
  readonly onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const lifts = measure.record === 'SANCTION';
  const words = lifts
    ? {
        title: `${SANCTION_LABELS[measure.kind]} 취소`,
        effect:
          '기록은 지우지 않고 취소로 표시하며, 다음 조치를 제안할 때 세지 않습니다. 다른 조치가 남아 있으면 그 제한은 이어집니다.',
        action: '조치 취소하기',
        busy: '취소하는 중',
      }
    : {
        title: `${TEXT_LABELS[measure.targetType]} 되돌리기`,
        ...(measure.targetType === 'NICKNAME'
          ? {
              effect: '임시 닉네임을 바꾸기 전 닉네임으로 되돌립니다.',
              action: '닉네임 되돌리기',
            }
          : {
              effect:
                '가린 글을 다른 회원이 다시 볼 수 있게 합니다. 회원이 그동안 글을 고쳤으면 지금 글이 보입니다. 다른 조치가 가린 글은 그대로 가려 둡니다.',
              action: '글 되돌리기',
            }),
        busy: '되돌리는 중',
      };
  const told = withdrawn ? '탈퇴한 회원이라 알림은 가지 않습니다.' : '회원에게 알림이 갑니다.';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onConfirm(reason.trim());
  }
  return (
    <Overlay
      id="close-measure"
      variant="confirm"
      title={words.title}
      description={`${words.effect} ${told}`}
      busy={pending}
      onClose={onClose}
      footer={
        <Button type="submit" form="close-measure-form" disabled={pending || reason.trim() === ''}>
          {pending ? words.busy : words.action}
        </Button>
      }
    >
      <form id="close-measure-form" aria-label={words.title} onSubmit={submit}>
        <TextAreaField
          id="close-measure-reason"
          label="이유(필수)"
          hint={`회원에게 보이지 않습니다. 회원의 개인정보는 쓰지 마세요.${lifts ? ' 취소하기 전에 passkey로 다시 확인합니다.' : ''}`}
          required
          disabled={pending}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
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
