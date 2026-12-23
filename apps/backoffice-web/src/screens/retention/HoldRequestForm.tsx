'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import type {
  RetentionHoldReason,
  RetentionLegalHoldReason,
  RetentionRequestCreate,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/fields';
import { formatKstDetail } from '@/ui/format';
import { RETENTION_HOLD_REASON_LABELS, RETENTION_LEGAL_HOLD_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { failureText, useFailure, type ResultMessage } from '@/ui/result-message';
import { EvidenceField } from './EvidenceField';
import { endOfDay, holdUntilDays } from './hold-request';
import { earliestDisposal, refusal, type PickedTargets } from './picked-targets';
import { PickedTargetsCard } from './PickedTargetsCard';

const REASONS = Object.entries(RETENTION_HOLD_REASON_LABELS) as [RetentionHoldReason, string][];
const LEGAL_KINDS = Object.entries(RETENTION_LEGAL_HOLD_LABELS) as [
  RetentionLegalHoldReason,
  string,
][];
const ENDS = [
  { endless: true, label: '기한 없음(1년마다 다시 검토)' },
  { endless: false, label: '날짜 정하기' },
] as const;

/**
 * The request to keep the marked targets past their deadline: a reason code, an end (only a legal hold may have none)
 * and the number of the document it rests on (operator-access OA-R7, data-retention.md).
 */
export function HoldRequestForm({
  picked,
  choice,
  onClear,
  onRequested,
}: {
  readonly picked: PickedTargets;
  readonly choice: ReactNode;
  readonly onClear: () => void;
  readonly onRequested: () => void;
}) {
  const failure = useFailure();
  const [reason, setReason] = useState<RetentionHoldReason | ''>('');
  const [endless, setEndless] = useState(true);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const { identities, vaultObjects } = picked;
  const legal = reason === 'LEGAL_HOLD';
  const noEnd = legal && endless;
  const refused = refusal(picked) !== null;
  const earliestDisposeAfter = earliestDisposal(picked);
  const [days] = useState(() => holdUntilDays(new Date().toISOString()));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (refused || !reason) return;
    const form = new FormData(event.currentTarget);
    const day = String(form.get('until') ?? '');
    if (!noEnd && !day) {
      setMessage(failureText('보존 기한을 고르세요.'));
      return;
    }
    const request: RetentionRequestCreate = {
      kind: 'RETENTION_HOLD',
      reason,
      ...(legal ? { legalHoldReason: String(form.get('legal')) as RetentionLegalHoldReason } : {}),
      evidenceDocumentNumber: String(form.get('evidence') ?? '').trim(),
      target: identities.length
        ? { type: 'RETAINED_IDENTITY', ids: [...identities] }
        : { type: 'RETAINED_VAULT_OBJECT', ids: vaultObjects.map(({ id }) => id) },
      holdUntil: noEnd ? null : endOfDay(day),
    };
    setPending(true);
    setMessage(null);
    const result = await withReauthentication(() => postBff('/api/retention/requests', request));
    setPending(false);
    if (!result.ok) {
      setMessage(failure(result.code));
      return;
    }
    onRequested();
  }

  return (
    <PickedTargetsCard title="보존 요청" picked={picked} pending={pending} onClear={onClear}>
      {choice}
      <form aria-label="보존 걸기 요청" className="flex flex-col gap-4" onSubmit={submit}>
        {identities.length ? (
          <p className="text-body text-fg-description">
            식별 정보에 보존을 걸면 그 회원의 보관 기록도 모두 함께 보존합니다. 나중에 보관되는
            기록도 들어갑니다. 일부 기록만 보존하려면 보관 기록을 골라 요청하세요.
          </p>
        ) : null}
        {earliestDisposeAfter ? (
          <Notice tone="warning" role="status">
            고른 대상 가운데 가장 빠른 파기 예정은 {formatKstDetail(earliestDisposeAfter)}입니다. 그
            전에 승인돼야 보존됩니다.
          </Notice>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id="retention-hold-reason"
            label="보존 사유"
            required
            value={reason}
            onChange={(event) => setReason(event.target.value as RetentionHoldReason | '')}
          >
            <option value="">고르세요</option>
            {REASONS.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </SelectField>
          {legal ? (
            <SelectField
              id="retention-hold-legal"
              name="legal"
              label="법적 보존 종류"
              required
              defaultValue=""
            >
              <option value="">고르세요</option>
              {LEGAL_KINDS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </SelectField>
          ) : null}
          <EvidenceField id="retention-hold-evidence" />
          {legal ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-label font-semibold text-fg-label">보존 기한</legend>
              <div className="flex flex-col gap-2 pt-1.5">
                {ENDS.map((option) => (
                  <label
                    key={option.label}
                    className="flex items-center gap-2 text-body text-fg-label"
                  >
                    <input
                      type="radio"
                      name="end"
                      checked={endless === option.endless}
                      onChange={() => setEndless(option.endless)}
                      className="size-4 focus-ring"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          {reason && !noEnd ? (
            <TextField
              id="retention-hold-until"
              name="until"
              type="date"
              label="보존할 마지막 날"
              hint={`${legal ? '' : '오늘부터 3년 안에서 정합니다. '}1년을 넘으면 1년마다 다시 검토합니다.`}
              required
              min={days.min}
              max={legal ? undefined : days.max}
            />
          ) : null}
        </div>
        {message ? (
          <Notice tone={message.tone} role={message.role}>
            {message.text}
          </Notice>
        ) : null}
        <Button type="submit" className="self-start" disabled={pending || refused}>
          {pending ? '요청하는 중' : '보존 요청 보내기'}
        </Button>
      </form>
    </PickedTargetsCard>
  );
}
