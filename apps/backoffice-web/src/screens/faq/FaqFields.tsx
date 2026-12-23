import { supportTicketCategorySchema } from '@repo/shared/support';
import { Card } from '@/ui/Card';
import { SelectField, TextAreaField, TextField } from '@/ui/fields';
import { SUPPORT_CATEGORY_LABELS } from '@/ui/labels';
import type { FaqForm } from './faq-form';

/** The text, the category and where members meet the article. */
export function FaqFields({
  form,
  onChange,
}: {
  readonly form: FaqForm;
  readonly onChange: (next: FaqForm) => void;
}) {
  const patch = (next: Partial<FaqForm>) => onChange({ ...form, ...next });
  return (
    <>
      <Card id="faq-content" title="내용">
        <SelectField
          id="faq-category"
          label="분류"
          value={form.category}
          onChange={(event) =>
            patch({ category: supportTicketCategorySchema.parse(event.target.value) })
          }
        >
          {supportTicketCategorySchema.options.map((category) => (
            <option key={category} value={category}>
              {SUPPORT_CATEGORY_LABELS[category]}
            </option>
          ))}
        </SelectField>
        <TextField
          id="faq-question"
          label="질문"
          value={form.question}
          maxLength={200}
          onChange={(event) => patch({ question: event.target.value })}
        />
        <TextAreaField
          id="faq-answer"
          label="답"
          hint="회원 화면에 줄바꿈까지 그대로 보입니다. 정책 문서와 다르게 쓰지 않고, 회원 개인정보는 쓰지 않습니다."
          rows={8}
          value={form.answer}
          maxLength={4_000}
          onChange={(event) => patch({ answer: event.target.value })}
        />
      </Card>
      <Card id="faq-places" title="보이는 곳">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id="faq-support-center-order"
            label="고객센터 순서"
            hint="작은 수가 먼저 보입니다. 비우면 고객센터에 보이지 않습니다."
            inputMode="numeric"
            maxLength={4}
            value={form.supportCenterOrder}
            onChange={(event) => patch({ supportCenterOrder: event.target.value })}
          />
          <TextField
            id="faq-landing-order"
            label="랜딩 순서"
            hint="작은 수가 먼저 보입니다. 비우면 랜딩에 보이지 않습니다."
            inputMode="numeric"
            maxLength={4}
            value={form.landingOrder}
            onChange={(event) => patch({ landingOrder: event.target.value })}
          />
        </div>
      </Card>
    </>
  );
}
