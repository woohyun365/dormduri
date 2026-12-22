import type { BackofficeNotice } from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstShort } from '@/ui/format';
import { NOTICE_SEVERITY_LABELS } from '@/ui/labels';
import { TimeText } from '@/ui/text';
import { fromKstInput, type NoticeForm } from './notice-form';

const BAND_TONES: Record<Exclude<BackofficeNotice['severity'], 'INFO'>, string> = {
  WARNING: 'border-stroke-warning bg-warning-weak text-fg-warning',
  MAINTENANCE: 'border-stroke-info bg-info-weak text-fg-info',
  CRITICAL: 'border-stroke-danger bg-danger-weak text-fg-danger',
};

const HEADING = 'text-label font-semibold text-fg-label';

/**
 * The words of the notice where members meet them: the list row, the band and the text. It follows what is on screen,
 * saved or not, and shows places and words, not the member screens' own look.
 */
export function NoticePreview({ form }: { readonly form: NoticeForm }) {
  const title = form.title.trim() || '제목 없음';
  const summary = form.summary.trim() || '요약 없음';
  const start = fromKstInput(form.startsAt);
  const maintenance =
    form.severity === 'MAINTENANCE' && form.maintenanceStartsAt && form.maintenanceEndsAt ? (
      <p className="text-caption tabular-nums">
        점검 <TimeText text={formatKstShort(fromKstInput(form.maintenanceStartsAt))} /> ~{' '}
        <TimeText text={formatKstShort(fromKstInput(form.maintenanceEndsAt))} /> KST
      </p>
    ) : null;
  return (
    <Card id="notice-preview" title="미리보기">
      <p className="text-caption text-fg-muted">
        저장하지 않은 변경도 보입니다. 보이는 자리와 글자를 확인하는 용도이고 모양은 회원 화면과
        다릅니다.
      </p>
      <section aria-labelledby="notice-preview-list" className="flex flex-col gap-2">
        <h3 id="notice-preview-list" className={HEADING}>
          공지 목록
        </h3>
        <div className="flex flex-col gap-1 rounded-card border border-stroke-subtle p-4 text-fg-neutral">
          <p className="text-label font-semibold text-fg-muted">
            {NOTICE_SEVERITY_LABELS[form.severity]}
          </p>
          <p className="text-body font-semibold wrap-anywhere">{title}</p>
          <p className="text-body text-fg-description wrap-anywhere">{summary}</p>
          {maintenance}
          <p className="text-caption text-fg-muted tabular-nums">
            {start ? <TimeText text={formatKstShort(start)} /> : '게시한 때'}
          </p>
        </div>
      </section>
      <section aria-labelledby="notice-preview-band" className="flex flex-col gap-2">
        <h3 id="notice-preview-band" className={HEADING}>
          화면 위 띠
        </h3>
        {form.severity === 'INFO' ? (
          <p className="text-body text-fg-description">
            이 중요도는 띠에 보이지 않고 목록과 상세에만 보입니다.
          </p>
        ) : (
          <div
            className={`flex flex-col gap-1 rounded-control border px-4 py-3 ${BAND_TONES[form.severity]}`}
          >
            <p className="text-body wrap-anywhere">
              <strong className="font-semibold">{NOTICE_SEVERITY_LABELS[form.severity]}</strong>{' '}
              {title}
            </p>
            {maintenance}
          </div>
        )}
        {form.severity === 'CRITICAL' ? (
          <p className="text-caption text-fg-muted">
            로그인한 회원에게는 제목과 요약이 창으로도 뜹니다.
          </p>
        ) : null}
      </section>
      <section aria-labelledby="notice-preview-body" className="flex flex-col gap-2">
        <h3 id="notice-preview-body" className={HEADING}>
          상세 본문
        </h3>
        <p className="text-body whitespace-pre-line text-fg-neutral wrap-anywhere">
          {form.body.trim() || '본문 없음'}
        </p>
      </section>
    </Card>
  );
}
