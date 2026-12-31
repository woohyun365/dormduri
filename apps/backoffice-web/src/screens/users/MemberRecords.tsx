'use client';

import { useState } from 'react';
import {
  MEMBER_AUTH_EVENT_DAYS,
  type BackofficeUserDetailResponse,
  type BackofficeViewPurpose,
} from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstSeconds, formatKstShort, shortId } from '@/ui/format';
import { RecordTable } from '@/ui/RecordTable';
import { StatusBadge } from '@/ui/status';
import { Tabs } from '@/ui/Tabs';
import { TimeText } from '@/ui/text';
import { CodeMailRecords } from './CodeMailRecords';
import { EarlierAccounts } from './EarlierAccounts';
import {
  academicSourceLabel,
  accountChangeLabel,
  actorLabel,
  eventTypeLabel,
  nicknameReasonLabel,
  SEVERITY,
} from './member-labels';
import { MemberMeasures, type MemberAccount } from './MemberMeasures';

type TabKey = 'auth-events' | 'code-mail' | 'measures' | 'changes';
const TABS = [
  { key: 'auth-events', label: '인증 사건' },
  { key: 'code-mail', label: '코드 메일' },
  { key: 'measures', label: '제재 이력' },
  { key: 'changes', label: '변경 이력' },
] as const satisfies readonly { key: TabKey; label: string }[];

/** Who made a change; an operator's change names its audit event. */
function actor(type: string, auditEventId: string | null) {
  return auditEventId ? `${actorLabel(type)}(감사 ${shortId(auditEventId)})` : actorLabel(type);
}

/**
 * A member's records in tabs. The open tab is screen state, not the address: another address would read the member again,
 * and every read is recorded as a view (operator-access.md OA-R12).
 */
export function MemberRecords({
  detail,
  purpose,
  account,
  canDecideSanctions,
  canDecideAppeals,
  onAccount,
}: {
  readonly detail: BackofficeUserDetailResponse;
  readonly purpose: BackofficeViewPurpose;
  readonly account: MemberAccount;
  readonly canDecideSanctions: boolean;
  readonly canDecideAppeals: boolean;
  readonly onAccount: (account: MemberAccount) => void;
}) {
  const [tab, setTab] = useState<TabKey>('auth-events');
  // Once opened the measures stay, only hidden: opening the tab again must not read, and record, them again.
  const [measuresOpened, setMeasuresOpened] = useState(false);
  const select = (key: TabKey) => {
    setTab(key);
    if (key === 'measures') setMeasuresOpened(true);
  };
  const { authEvents, accountChanges, nicknameChanges, academicChanges, codeMail } = detail;
  return (
    <Tabs id="member" label="회원 기록" tabs={TABS} current={tab} onSelect={select}>
      {tab === 'auth-events' ? (
        <Card id="member-auth-events" title="인증 사건" flush>
          <RecordTable
            label="인증 사건 기록"
            columns={['때(KST)', '사건', '정도', '이메일 구분값']}
            rows={authEvents.items.map((event) => ({
              key: event.id,
              cells: [
                <TimeText key="at" text={formatKstSeconds(event.occurredAt)} />,
                eventTypeLabel(event.type),
                <StatusBadge key="severity" meaning={SEVERITY[event.severity].meaning}>
                  {SEVERITY[event.severity].label}
                </StatusBadge>,
                event.emailHashPrefix ?? '—',
              ],
            }))}
            empty={`최근 ${MEMBER_AUTH_EVENT_DAYS}일 동안 인증 사건이 없습니다.`}
            truncated={authEvents.truncated}
          />
        </Card>
      ) : null}
      {tab === 'code-mail' && codeMail ? (
        <CodeMailRecords
          codeMail={codeMail}
          note="학교 이메일로 보낸 코드만 보입니다. 복구 이메일 확인과 이메일 찾기 코드는 회원 찾기에서 그 주소로 조회하세요."
        />
      ) : null}
      {measuresOpened ? (
        <div className="contents" hidden={tab !== 'measures'}>
          <MemberMeasures
            userId={detail.user.id}
            purpose={purpose}
            account={account}
            canDecide={canDecideSanctions}
            canDecideAppeals={canDecideAppeals}
            onAccount={onAccount}
          >
            <EarlierAccounts userId={detail.user.id} purpose={purpose} />
          </MemberMeasures>
        </div>
      ) : null}
      {tab === 'changes' ? (
        <>
          <Card id="member-account-changes" title="계정" flush>
            <RecordTable
              label="계정 변경 이력"
              columns={['때(KST)', '변경', '바꾼 사람']}
              rows={accountChanges.items.map((change) => ({
                key: change.id,
                cells: [
                  <TimeText key="at" text={formatKstShort(change.occurredAt)} />,
                  accountChangeLabel(change.type),
                  actor(change.actorType, change.operatorAuditEventId),
                ],
              }))}
              empty="계정 변경 기록이 없습니다."
              truncated={accountChanges.truncated}
              minWidth="min-w-0"
            />
          </Card>
          <Card id="member-nickname-changes" title="닉네임" flush>
            <RecordTable
              label="닉네임 변경 이력"
              columns={['때(KST)', '전', '후', '이유', '바꾼 사람']}
              rows={nicknameChanges.items.map((change) => ({
                key: change.id,
                cells: [
                  <TimeText key="at" text={formatKstShort(change.changedAt)} />,
                  change.previousNickname,
                  change.nextNickname,
                  nicknameReasonLabel(change.reason),
                  actor(change.actorType, change.operatorAuditEventId),
                ],
              }))}
              empty="닉네임을 바꾼 기록이 없습니다."
              truncated={nicknameChanges.truncated}
            />
          </Card>
          <Card id="member-academic-changes" title="단과대·출생 연도" flush>
            <RecordTable
              label="단과대·출생 연도 변경 이력"
              columns={['때(KST)', '이유', '바꾼 사람']}
              rows={academicChanges.items.map((change) => ({
                key: change.id,
                cells: [
                  <TimeText key="at" text={formatKstShort(change.changedAt)} />,
                  academicSourceLabel(change.source),
                  actorLabel(change.actorType),
                ],
              }))}
              empty="단과대나 출생 연도를 바꾼 기록이 없습니다."
              truncated={academicChanges.truncated}
              minWidth="min-w-0"
            />
          </Card>
        </>
      ) : null}
    </Tabs>
  );
}
