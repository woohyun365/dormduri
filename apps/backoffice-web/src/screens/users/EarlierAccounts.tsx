'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Route } from 'next';
import type {
  BackofficeEarlierAccountsResponse,
  BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import {
  contentMeasureLabel,
  contentState,
  SANCTION_LABELS,
  sanctionState,
} from '@/screens/measures/measure-labels';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail, formatKstShort } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { RecordTable, type RecordRow } from '@/ui/RecordTable';
import { useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';

type EarlierAccount = BackofficeEarlierAccountsResponse['accounts'][number];
type EarlierMeasure = EarlierAccount['measures'][number];

function rowOf(measure: EarlierMeasure, index: number): RecordRow {
  const sanction = measure.record === 'SANCTION';
  const state = sanction ? sanctionState(measure) : contentState(measure);
  const end = sanction ? measure.endsAt : measure.closedAt;
  return {
    key: String(index),
    cells: [
      <span key="name" className="font-semibold">
        {sanction ? SANCTION_LABELS[measure.kind] : contentMeasureLabel(measure)}
      </span>,
      <StatusBadge key="state" meaning={state.meaning}>
        {state.label}
      </StatusBadge>,
      <span key="period">
        <TimeText text={formatKstShort(measure.startsAt)} />
        {end ? (
          <span className="block text-fg-muted">
            ~ <TimeText text={formatKstShort(end)} />
          </span>
        ) : null}
      </span>,
    ],
  };
}

/**
 * The counted measures of the accounts the member had before, as kinds, states and times. The API records the read
 * (operator-access.md OA-R12), so it happens once, with the measures of this account. Without such an account there is no card.
 */
export function EarlierAccounts({
  userId,
  purpose,
}: {
  readonly userId: string;
  readonly purpose: BackofficeViewPurpose;
}) {
  const failure = useFailure();
  const [accounts, setAccounts] = useState<readonly EarlierAccount[]>([]);
  const [loadFailure, setLoadFailure] = useState<ResultMessage | null>(null);
  const [reading, setReading] = useState(true);
  const load = useCallback(async () => {
    setReading(true);
    const result = await postBff<BackofficeEarlierAccountsResponse>(
      `/api/users/${userId}/earlier-accounts`,
      { purpose },
    );
    if (result.ok) setAccounts(result.data.accounts);
    setLoadFailure(result.ok ? null : failure(result.code));
    setReading(false);
  }, [failure, purpose, userId]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void load();
  }, [load]);

  const progress = (
    <p role="status" className="text-body text-fg-description">
      전 계정의 제재 이력을 불러오는 중입니다.
    </p>
  );
  // A failed read keeps its card while it is read again: no card means no earlier account.
  if (loadFailure) {
    return (
      <Card id="member-earlier-accounts" title="전 계정의 제재 이력">
        {reading ? (
          progress
        ) : (
          <Notice tone={loadFailure.tone} role={loadFailure.role}>
            {loadFailure.text}
          </Notice>
        )}
        <Button
          tone="secondary"
          className="self-start"
          disabled={reading}
          onClick={() => void load()}
        >
          다시 불러오기
        </Button>
      </Card>
    );
  }
  if (reading) return progress;
  if (!accounts.length) return null;
  return (
    <Card id="member-earlier-accounts" title="전 계정의 제재 이력" flush>
      <ul className="divide-y divide-stroke-subtle">
        {accounts.map((account, index) => (
          <li key={account.userId} className={index ? 'pt-stack' : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-card pb-4 text-body">
              <p className="text-fg-neutral">
                탈퇴 <TimeText text={formatKstDetail(account.withdrawnAt)} />
              </p>
              <TextLink href={`/users/${account.userId}?purpose=${purpose}` as Route}>
                전 계정 열기
                <span className="sr-only">, 탈퇴 {formatKstShort(account.withdrawnAt)}</span>
              </TextLink>
            </div>
            <RecordTable
              label={
                accounts.length > 1 ? `전 계정 ${index + 1}의 조치 목록` : '전 계정의 조치 목록'
              }
              columns={['조치', '상태', '기간(KST)']}
              rows={account.measures.map(rowOf)}
              empty=""
              minWidth="min-w-0 table-fixed"
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
