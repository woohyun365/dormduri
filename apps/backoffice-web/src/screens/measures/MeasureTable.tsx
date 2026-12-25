import type { Route } from 'next';
import type { BackofficeUserSanctionsResponse, MemberMeasure } from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { formatKstShort, shortId } from '@/ui/format';
import { RecordTable } from '@/ui/RecordTable';
import { StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import {
  contentState,
  measureName as name,
  REASON_LABELS,
  sanctionState,
  SEVERITY_LABELS,
} from './measure-labels';

export type MeasureAction = 'revoke' | 'replace' | 'restore';

/** A suspension nobody gave an end: it lasts until an operator lifts it. */
export function isOpenEnded(measure: MemberMeasure): boolean {
  return (
    measure.record === 'SANCTION' &&
    measure.kind === 'SUSPENSION' &&
    measure.state === 'ACTIVE' &&
    measure.endsAt === null
  );
}

function Period({ measure }: { readonly measure: MemberMeasure }) {
  const end =
    measure.record === 'SANCTION' ? (measure.closedAt ?? measure.endsAt) : measure.closedAt;
  return (
    <>
      <TimeText text={formatKstShort(measure.startsAt)} />
      {end ? (
        <span className="block text-fg-muted">
          ~ <TimeText text={formatKstShort(end)} />
        </span>
      ) : null}
      {isOpenEnded(measure) ? (
        <span className="block">
          <StatusBadge meaning="danger">끝을 정하지 않음</StatusBadge>
        </span>
      ) : null}
    </>
  );
}

const CLOSED_WORDS = { REVOKED: '취소한', REPLACED: '바꾼' } as const;

function closedWord(measure: MemberMeasure): string {
  return measure.record === 'SANCTION' && measure.state in CLOSED_WORDS
    ? CLOSED_WORDS[measure.state as keyof typeof CLOSED_WORDS]
    : '되돌린';
}

function Why({ measure }: { readonly measure: MemberMeasure }) {
  const note = measure.record === 'SANCTION' ? measure.basis : null;
  return (
    <div className="flex min-w-40 flex-col gap-1">
      <span>
        {measure.reason ? REASON_LABELS[measure.reason] : '—'}
        {measure.record === 'SANCTION' && measure.severity
          ? `(${SEVERITY_LABELS[measure.severity]})`
          : ''}
      </span>
      {measure.reportId ? (
        <TextLink href={`/reports/${measure.reportId}` as Route}>
          신고 {shortId(measure.reportId)}
        </TextLink>
      ) : null}
      {note ? (
        <span className="text-caption text-fg-muted wrap-anywhere">신고 없이 조치: {note}</span>
      ) : null}
      {measure.closeReason ? (
        <span className="text-caption text-fg-muted wrap-anywhere">
          {closedWord(measure)} 이유: {measure.closeReason}
        </span>
      ) : null}
    </div>
  );
}

/** What an operator who decides appeals can do from a measure: open its appeal, or write down one sent by mail. */
export interface MeasureAppeals {
  readonly appealed: BackofficeUserSanctionsResponse['appealed'];
  readonly onRecord: (measure: MemberMeasure) => void;
}

/**
 * A member's measures, the newest first. `onAct` is absent when the operator only reads. A withdrawn member's rows show the
 * kind, the state and the times (operator-access.md OA-R12), and a measure can still be lifted but not replaced.
 */
export function MeasureTable({
  measures,
  withdrawn,
  busy = false,
  onAct,
  appeals,
}: {
  readonly measures: readonly MemberMeasure[];
  readonly withdrawn: boolean;
  readonly busy?: boolean;
  readonly onAct?: (action: MeasureAction, measure: MemberMeasure) => void;
  readonly appeals?: MeasureAppeals;
}) {
  const actions = (measure: MemberMeasure): readonly (readonly [MeasureAction, string])[] => {
    if (measure.record === 'CONTENT_MEASURE') {
      if (measure.state !== 'HIDDEN') return [];
      return [['restore', measure.targetType === 'NICKNAME' ? '되돌리기' : '글 되돌리기']];
    }
    if (measure.state === 'REVOKED' || measure.state === 'REPLACED') return [];
    const revoke = ['revoke', '취소'] as const;
    return measure.replacementSteps ? [revoke, ['replace', '바꾸기']] : [revoke];
  };
  /** A measure takes one appeal, and none when it came from the decision on another (incident-enforcement.md IE-R9). */
  const appeal = (measure: MemberMeasure, { appealed, onRecord }: MeasureAppeals) => {
    const taken = appealed.find(({ measureId }) => measureId === measure.id);
    const about = `${name(measure)}, ${formatKstShort(measure.startsAt)}`;
    if (!taken) {
      return (
        <Button
          tone="secondary"
          size="sm"
          disabled={busy}
          aria-label={`메일 이의 적기: ${about}`}
          onClick={() => onRecord(measure)}
        >
          메일 이의 적기
        </Button>
      );
    }
    return taken.ticketId ? (
      <TextLink href={`/appeals/${taken.ticketId}` as Route}>
        이의 보기<span className="sr-only"> {about}</span>
      </TextLink>
    ) : null;
  };
  return (
    <RecordTable
      label="조치 목록"
      columns={[
        '조치',
        '상태',
        '기간(KST)',
        ...(withdrawn ? [] : ['사유']),
        ...(onAct || appeals ? ['할 일'] : []),
      ]}
      rows={measures.map((measure) => {
        const state =
          measure.record === 'SANCTION' ? sanctionState(measure) : contentState(measure);
        return {
          key: measure.id,
          cells: [
            <span key="name" className="font-semibold">
              {name(measure)}
            </span>,
            <StatusBadge key="state" meaning={state.meaning}>
              {state.label}
            </StatusBadge>,
            <Period key="period" measure={measure} />,
            ...(withdrawn ? [] : [<Why key="why" measure={measure} />]),
            ...(onAct || appeals
              ? [
                  <div key="act" className="flex flex-wrap items-center gap-2">
                    {(onAct ? actions(measure) : []).map(([action, label]) => (
                      <Button
                        key={action}
                        tone="secondary"
                        size="sm"
                        disabled={busy}
                        aria-label={`${name(measure)} ${label}, ${formatKstShort(measure.startsAt)}`}
                        onClick={() => onAct?.(action, measure)}
                      >
                        {label}
                      </Button>
                    ))}
                    {appeals ? appeal(measure, appeals) : null}
                  </div>,
                ]
              : []),
          ],
        };
      })}
      empty="제재나 글을 가린 기록이 없습니다."
    />
  );
}
