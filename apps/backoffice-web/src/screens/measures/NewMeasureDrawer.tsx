import { useState, type FormEvent } from 'react';
import type {
  BackofficeUserSanctionsResponse,
  MemberMeasure,
  NewMeasure,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { TextAreaField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { SANCTION_LABELS, stopsAccount, type SuggestedSteps } from './measure-labels';
import { chosenMeasure, emptyMeasure, MeasureChoice } from './MeasureChoice';

/** The refusal sits under a form longer than the drawer, so it takes the view and the focus. */
function showFailure(notice: HTMLDivElement | null) {
  notice?.focus({ preventScroll: true });
  notice?.scrollIntoView({ block: 'center' });
}

/**
 * A measure without a report, or another measure in the place of one (incident-enforcement.md IE-R6, IE-R7). A suspension
 * that replaces a suspension or a ban runs from the first one's start.
 */
export function NewMeasureDrawer({
  replaced,
  suggested,
  participation,
  pending,
  failure,
  onSubmit,
  onClose,
}: {
  readonly replaced: Extract<MemberMeasure, { record: 'SANCTION' }> | null;
  readonly suggested: SuggestedSteps;
  readonly participation: BackofficeUserSanctionsResponse['participation'];
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onSubmit: (measure: NewMeasure, note: string) => void;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => emptyMeasure(replaced?.reason));
  const [note, setNote] = useState('');
  const chosen = chosenMeasure(draft, suggested, participation);
  const title = replaced ? `${SANCTION_LABELS[replaced.kind]} 바꾸기` : '신고 없이 조치하기';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen) onSubmit(chosen, note.trim());
  }
  return (
    <Overlay
      id="new-measure"
      title={title}
      description={
        replaced
          ? '지금 조치를 끝내고 새 조치를 둡니다. 회원에게 새 조치의 알림이 갑니다.'
          : '신고가 없어도 운영자가 확인한 근거가 있으면 조치할 수 있습니다. 회원에게는 조치와 사유 분류만 알립니다.'
      }
      busy={pending}
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form="new-measure-form"
          tone="danger-solid"
          disabled={pending || !chosen || note.trim() === ''}
        >
          {pending ? '처리하는 중' : replaced ? '조치 바꾸기' : '조치하기'}
        </Button>
      }
    >
      <form
        id="new-measure-form"
        aria-label={title}
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <MeasureChoice
          id="new-measure"
          draft={draft}
          suggested={suggested}
          participation={participation}
          keepsStart={stopsAccount(replaced?.kind)}
          disabled={pending}
          onChange={setDraft}
        />
        <TextAreaField
          id="new-measure-note"
          label={replaced ? '바꾸는 이유(필수)' : '근거(필수)'}
          hint={
            replaced
              ? '회원에게 보이지 않습니다. 회원의 개인정보는 쓰지 마세요.'
              : '무엇을 어떻게 확인했는지 적으세요. 회원에게 보이지 않습니다. 회원의 개인정보는 쓰지 마세요.'
          }
          required
          disabled={pending}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <p className="text-caption text-fg-description">
          이용 정지와 영구 정지, 조치를 바꾸는 일은 passkey로 다시 확인합니다.
        </p>
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role} focusRef={showFailure}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
