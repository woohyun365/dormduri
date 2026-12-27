import { NOTICE_TITLE_MAX_LENGTH, type BackofficeNotice } from '@repo/shared/backoffice';
import { noticeSeveritySchema } from '@repo/shared/notices';
import { Card } from '@/ui/Card';
import { SelectField, TextAreaField, TextField } from '@/ui/fields';
import { NOTICE_SEVERITY_LABELS } from '@/ui/labels';
import { withMaintenanceEnd, type NoticeForm } from './notice-form';

/** Where members meet a notice of each importance (notification-inbox.md NI-R7). */
export const NOTICE_SEVERITY_PLACES: Record<BackofficeNotice['severity'], string> = {
  INFO: '공지 목록과 상세에만 보입니다.',
  WARNING: '목록과 상세, 화면 위 띠에 보입니다.',
  MAINTENANCE: '목록과 상세, 화면 위 띠에 보이고 점검 시각을 함께 보입니다.',
  CRITICAL: '목록과 상세, 화면 위 띠에 보이고 로그인한 회원에게는 창으로도 뜹니다.',
};

/** The text, the importance and the times of a notice. A published notice shows its start but does not move it. */
export function NoticeFields({
  form,
  startEditable,
  onChange,
}: {
  readonly form: NoticeForm;
  readonly startEditable: boolean;
  readonly onChange: (next: NoticeForm) => void;
}) {
  const patch = (next: Partial<NoticeForm>) => onChange({ ...form, ...next });
  return (
    <>
      <Card id="notice-content" title="내용">
        <TextField
          id="notice-title"
          label="제목"
          hint={`${form.title.length} / ${NOTICE_TITLE_MAX_LENGTH}자`}
          value={form.title}
          maxLength={NOTICE_TITLE_MAX_LENGTH}
          onChange={(event) => patch({ title: event.target.value })}
        />
        <TextAreaField
          id="notice-summary"
          label="요약"
          rows={2}
          value={form.summary}
          maxLength={240}
          onChange={(event) => patch({ summary: event.target.value })}
        />
        <TextAreaField
          id="notice-body"
          label="본문"
          hint="광고성 정보와 회원 개인정보는 쓰지 않습니다."
          rows={10}
          value={form.body}
          maxLength={10_000}
          onChange={(event) => patch({ body: event.target.value })}
        />
      </Card>
      <Card id="notice-times" title="중요도와 시각">
        <div className="flex flex-col gap-1.5">
          <SelectField
            id="notice-severity"
            label="중요도"
            value={form.severity}
            aria-describedby="notice-severity-place"
            onChange={(event) =>
              patch({ severity: noticeSeveritySchema.parse(event.target.value) })
            }
          >
            {noticeSeveritySchema.options.map((severity) => (
              <option key={severity} value={severity}>
                {NOTICE_SEVERITY_LABELS[severity]}
              </option>
            ))}
          </SelectField>
          <p id="notice-severity-place" className="text-caption text-fg-muted">
            {NOTICE_SEVERITY_PLACES[form.severity]}
          </p>
        </div>
        {form.severity === 'MAINTENANCE' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="notice-maintenance-start"
              type="datetime-local"
              label="점검 시작(KST)"
              value={form.maintenanceStartsAt}
              onChange={(event) => patch({ maintenanceStartsAt: event.target.value })}
            />
            <TextField
              id="notice-maintenance-end"
              type="datetime-local"
              label="점검 끝(KST)"
              hint="게시 끝을 따로 정하지 않으면 점검 끝과 같게 둡니다."
              value={form.maintenanceEndsAt}
              onChange={(event) => onChange(withMaintenanceEnd(form, event.target.value))}
            />
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="notice-start"
            type="datetime-local"
            label="게시 시작(KST)"
            hint={
              startEditable
                ? '비우면 게시할 때 바로 보입니다. 뒤 시각을 정하면 게시할 때 예약됩니다.'
                : '게시한 뒤에는 바꾸지 않습니다. 예약한 공지는 예약을 취소하고 다시 정합니다.'
            }
            value={form.startsAt}
            disabled={!startEditable}
            onChange={(event) => patch({ startsAt: event.target.value })}
          />
          <TextField
            id="notice-end"
            type="datetime-local"
            label="게시 끝(KST)"
            hint="비우면 내릴 때까지 보입니다."
            value={form.endsAt}
            onChange={(event) => patch({ endsAt: event.target.value })}
          />
        </div>
      </Card>
    </>
  );
}
