'use client';

import { useRouter } from 'next/navigation';
import { startTransition, useOptimistic, useState, type ReactNode } from 'react';
import type { AuthEventListResponse } from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { SelectField } from '@/ui/fields';
import { formatKstSeconds } from '@/ui/format';
import { PageHeader } from '@/ui/PageHeader';
import { RecordTable } from '@/ui/RecordTable';
import { StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { authEventHref, EVENT_PERIODS, type AuthEventAddress } from './auth-event-address';
import { EVENT_ACCOUNT_LABELS, EVENT_TYPES, eventTypeLabel, SEVERITY } from './member-labels';

/**
 * 인증 사건: how many login and mail events each day has and the events themselves, the newest first. Nothing here names a
 * member, so reading it records no view. `charts` arrives apart from the list, which does not wait for the counts: another
 * kind or older events bring the same counts again, so the ones on the screen stay until `period` changes.
 */
export function AuthEventsScreen({
  address,
  period,
  list,
  charts,
}: {
  readonly address: AuthEventAddress;
  /** The dates the charts count. */
  readonly period: string;
  readonly list: AuthEventListResponse;
  readonly charts: ReactNode;
}) {
  const router = useRouter();
  const { days, type } = address;
  const [counted, setCounted] = useState({ period, charts });
  if (counted.period !== period) setCounted({ period, charts });
  // The address changes only when its list is there; the field shows what was chosen meanwhile.
  const [chosen, setChosen] = useOptimistic(type ?? '');
  return (
    <>
      <PageHeader title="인증 사건" meta="로그인과 인증 메일에서 일어난 일을 봅니다." />
      <StatusFilter
        label="기간"
        items={EVENT_PERIODS.map((period) => ({
          key: String(period),
          label: `최근 ${period}일`,
          href: authEventHref({ days: period, type }),
          current: period === days,
        }))}
      />
      {counted.charts}
      <Card
        id="auth-event-list"
        title="사건 목록"
        flush
        action={
          <SelectField
            id="auth-event-type"
            label="종류(목록만)"
            value={chosen}
            onChange={(event) => {
              const { value } = event.target;
              startTransition(() => {
                setChosen(value);
                router.push(authEventHref({ days, type: value || undefined }));
              });
            }}
          >
            <option value="">모든 종류</option>
            {EVENT_TYPES.map((option) => (
              <option key={option} value={option}>
                {eventTypeLabel(option)}
              </option>
            ))}
          </SelectField>
        }
      >
        <RecordTable
          label="인증 사건 목록"
          columns={['때(KST)', '사건', '정도', '계정 구분', 'email 구분값']}
          rows={list.events.map((event) => ({
            key: event.id,
            cells: [
              <TimeText key="at" text={formatKstSeconds(event.occurredAt)} />,
              eventTypeLabel(event.type),
              <StatusBadge key="severity" meaning={SEVERITY[event.severity].meaning}>
                {SEVERITY[event.severity].label}
              </StatusBadge>,
              EVENT_ACCOUNT_LABELS[event.account],
              event.emailHashPrefix ?? '—',
            ],
          }))}
          empty="이 조건의 사건이 없습니다."
        />
        {list.nextPage ? (
          <div className="border-t border-stroke-subtle px-card py-3">
            <TextLink href={authEventHref(address, list.nextPage)} className="text-body">
              더 오래된 사건
            </TextLink>
          </div>
        ) : null}
      </Card>
      <p className="text-caption text-fg-description">
        email 구분값은 같은 주소의 사건을 묶어 보는 값입니다. 주소는 보이지 않습니다.
      </p>
    </>
  );
}
