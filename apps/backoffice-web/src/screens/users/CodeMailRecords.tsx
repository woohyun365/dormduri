import {
  CODE_MAIL_REQUEST_DAYS,
  type BackofficeCodeMailLookupResponse,
} from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstShort, formatThreshold, formatWait } from '@/ui/format';
import { RecordTable } from '@/ui/RecordTable';
import { StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { CODE_MAIL_PURPOSE_LABELS, CODE_MAIL_STATUS } from './member-labels';

/**
 * The code requests of one address in the last seven days and how close each purpose is to its limit. The code itself is
 * never here. `note` says what the address leaves out.
 */
export function CodeMailRecords({
  codeMail,
  note,
}: {
  readonly codeMail: BackofficeCodeMailLookupResponse;
  readonly note?: string;
}) {
  return (
    <>
      <Card id="code-mail-limits" title="요청 제한" flush>
        <RecordTable
          label="코드 메일 요청 제한"
          columns={['용도', '기간', '요청 수', '지금']}
          rows={codeMail.limits.map((limit) => ({
            key: `${limit.purpose}-${limit.windowSeconds}`,
            cells: [
              CODE_MAIL_PURPOSE_LABELS[limit.purpose],
              `${formatThreshold(limit.windowSeconds)} 동안`,
              `${limit.requestCount} / ${limit.limit}`,
              limit.retryAfterSeconds === null ? (
                <StatusBadge key="now" meaning="success">
                  요청할 수 있음
                </StatusBadge>
              ) : (
                <StatusBadge key="now" meaning="warning">
                  {formatWait(limit.retryAfterSeconds)} 뒤 가능
                </StatusBadge>
              ),
            ],
          }))}
          empty="적용 중인 제한이 없습니다."
        />
      </Card>
      <Card id="code-mail-requests" title={`최근 ${CODE_MAIL_REQUEST_DAYS}일의 요청`} flush>
        <RecordTable
          label="코드 메일 요청 기록"
          columns={['요청한 때(KST)', '용도', '메일', '보낸 횟수', '실패 구분', '끝난 때(KST)']}
          rows={codeMail.requests.items.map((request, index) => ({
            key: `${request.requestedAt}-${index}`,
            cells: [
              <TimeText key="at" text={formatKstShort(request.requestedAt)} />,
              CODE_MAIL_PURPOSE_LABELS[request.purpose],
              request.mail ? (
                <StatusBadge key="mail" meaning={CODE_MAIL_STATUS[request.mail.status].meaning}>
                  {CODE_MAIL_STATUS[request.mail.status].label}
                </StatusBadge>
              ) : (
                '보낼 대상 없음'
              ),
              request.mail?.attemptCount ?? '—',
              request.mail?.failureCategory ?? '—',
              <TimeText key="done" text={formatKstShort(request.mail?.completedAt ?? null)} />,
            ],
          }))}
          empty={`최근 ${CODE_MAIL_REQUEST_DAYS}일 동안 요청한 기록이 없습니다.`}
          truncated={codeMail.requests.truncated}
          minWidth="min-w-160"
        />
      </Card>
      <div className="flex flex-col gap-1 text-caption text-fg-description">
        {note ? <p>{note}</p> : null}
        <p>거절된 요청은 요청 제한 표에서 보세요.</p>
      </div>
    </>
  );
}
