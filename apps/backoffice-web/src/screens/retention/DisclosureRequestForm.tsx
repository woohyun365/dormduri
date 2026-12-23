'use client';

import { useState, type FormEvent } from 'react';
import {
  RETENTION_EXPORT_REASONS,
  RETENTION_REQUEST_MAX_TARGETS,
  type RetainedIdentityItem,
  type RetentionAccessReason,
  type RetentionRequestCreate,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { SelectField, TextField } from '@/ui/fields';
import {
  RETAINED_IDENTITY_ITEM_LABELS,
  RETENTION_EVIDENCE_HINTS,
  RETENTION_REASON_LABELS,
} from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { failureText, useFailure, type ResultMessage } from '@/ui/result-message';
import { countSummary } from './disclosure-request';
import { pickedCounts, type PickedTargets } from './picked-targets';

const REASONS = Object.keys(RETENTION_REASON_LABELS) as RetentionAccessReason[];
const ITEMS = Object.keys(RETAINED_IDENTITY_ITEM_LABELS) as RetainedIdentityItem[];

function allowsExport(reason: RetentionAccessReason): boolean {
  return (RETENTION_EXPORT_REASONS as readonly string[]).includes(reason);
}

/** Why the marked targets cannot go in one request, or null. */
function refusal({ identities, vaultObjects }: PickedTargets): string | null {
  if (identities.length && vaultObjects.length) {
    return '한 요청에는 식별 정보와 보관 기록 가운데 하나만 담을 수 있습니다.';
  }
  if (identities.length + vaultObjects.length > RETENTION_REQUEST_MAX_TARGETS) {
    return `한 요청에는 대상을 ${RETENTION_REQUEST_MAX_TARGETS}건까지 담을 수 있습니다.`;
  }
  return null;
}

/**
 * The request to open the marked targets: a reason code, the number of the document it rests on and, for retained
 * identities, the fields to open. No free text is asked for (operator-access OA-R7).
 */
export function DisclosureRequestForm({
  picked,
  canExport,
  onClear,
  onRequested,
}: {
  readonly picked: PickedTargets;
  readonly canExport: boolean;
  readonly onClear: () => void;
  readonly onRequested: () => void;
}) {
  const failure = useFailure();
  const [reason, setReason] = useState<RetentionAccessReason | ''>('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const { identities, vaultObjects } = picked;
  const refused = refusal(picked);
  const summary = [
    identities.length ? `식별 정보 ${identities.length}건` : null,
    vaultObjects.length ? `보관 기록 ${vaultObjects.length}건` : null,
  ]
    .filter(Boolean)
    .join(', ');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (refused || !reason) return;
    const form = new FormData(event.currentTarget);
    const items = ITEMS.filter((item) => form.get(item) === 'on');
    if (identities.length && !items.length) {
      setMessage(failureText('열람할 항목을 하나 이상 고르세요.'));
      return;
    }
    const request: RetentionRequestCreate = {
      kind: 'RETENTION_DISCLOSURE',
      reason,
      evidenceDocumentNumber: String(form.get('evidence') ?? '').trim(),
      ...(identities.length
        ? { target: { type: 'RETAINED_IDENTITY', ids: [...identities] }, identityItems: items }
        : {
            target: { type: 'RETAINED_VAULT_OBJECT', ids: vaultObjects.map(({ id }) => id) },
          }),
      includeExport: form.get('export') === 'on',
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
    <Card id="retention-request" title="열람 요청">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body font-semibold text-fg-neutral tabular-nums">
            고른 대상: {summary}
          </p>
          {vaultObjects.length ? (
            <p className="text-caption text-fg-description tabular-nums">
              {countSummary(pickedCounts(vaultObjects))}
            </p>
          ) : null}
        </div>
        <Button tone="secondary" size="sm" disabled={pending} onClick={onClear}>
          모두 빼기
        </Button>
      </div>
      {refused ? (
        <Notice tone="warning" role="status">
          {refused}
        </Notice>
      ) : null}
      <form aria-label="열람 요청" className="flex flex-col gap-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id="retention-reason"
            label="사유"
            required
            value={reason}
            onChange={(event) => setReason(event.target.value as RetentionAccessReason | '')}
          >
            <option value="">고르세요</option>
            {REASONS.map((code) => (
              <option key={code} value={code}>
                {RETENTION_REASON_LABELS[code]}
              </option>
            ))}
          </SelectField>
          <TextField
            id="retention-evidence"
            name="evidence"
            label="근거 문서 번호"
            hint={`${reason ? `${RETENTION_EVIDENCE_HINTS[reason]}입니다. ` : ''}한글·영문·숫자와 . _ / - 만 64자까지 쓸 수 있습니다. 사용자 개인정보는 쓰지 마세요.`}
            autoComplete="off"
            required
            maxLength={64}
            pattern="[A-Za-z0-9가-힣._\/\-]{1,64}"
          />
        </div>
        {identities.length ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-label font-semibold text-fg-label">열람 항목</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1.5">
              {ITEMS.map((item) => (
                <label key={item} className="flex items-center gap-2 text-body text-fg-label">
                  <input type="checkbox" name={item} className="size-4 focus-ring" />
                  {RETAINED_IDENTITY_ITEM_LABELS[item]}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {canExport && reason && allowsExport(reason) ? (
          <label className="flex items-center gap-2 text-body text-fg-label">
            <input type="checkbox" name="export" className="size-4 focus-ring" />
            파일로 내려받기 포함
          </label>
        ) : null}
        {message ? (
          <Notice tone={message.tone} role={message.role}>
            {message.text}
          </Notice>
        ) : null}
        <Button type="submit" className="self-start" disabled={pending || refused !== null}>
          {pending ? '요청하는 중' : '열람 요청 보내기'}
        </Button>
      </form>
    </Card>
  );
}
