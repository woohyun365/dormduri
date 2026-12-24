import { useState, type FormEvent, type ReactNode } from 'react';
import type {
  ModerationTerm,
  ModerationTermCreateRequest,
  ModerationTermUpdateRequest,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import {
  TERM_CATEGORY_LABELS,
  TERM_MATCH_LABELS,
  TERM_REASON_LABELS,
  TERM_SURFACE_LABELS,
} from './moderation-labels';
import { TERM_TEXT_INPUT } from './term-address';

const options = (labels: Readonly<Record<string, string>>): ReactNode =>
  Object.entries(labels).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));

export type TermWrite =
  | { readonly kind: 'create'; readonly body: ModerationTermCreateRequest }
  | { readonly kind: 'update'; readonly id: string; readonly body: ModerationTermUpdateRequest };

/** Adds a word, or changes how one the operators added applies. Another word or category is another entry. */
export function TermDrawer({
  term,
  pending,
  failure,
  onSave,
  onClose,
}: {
  /** The word to change; null adds one. */
  readonly term: ModerationTerm | null;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onSave: (write: TermWrite) => void;
  readonly onClose: () => void;
}) {
  const [category, setCategory] = useState<ModerationTerm['category']>(
    term?.category ?? 'BLOCKED_TEXT',
  );
  const reserved = category === 'RESERVED_NICKNAME';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const applies = {
      category,
      matchMode: form.matchMode as ModerationTerm['matchMode'],
      // A reserved nickname applies to nicknames only, so its form has no choice.
      surface: reserved ? 'NICKNAME' : (form.surface as ModerationTerm['surface']),
      reason: form.reason as ModerationTermCreateRequest['reason'],
    } as const;
    onSave(
      term
        ? {
            kind: 'update',
            id: term.id,
            body: {
              ...applies,
              isActive: form.isActive === 'true',
              expectedUpdatedAt: term.updatedAt,
            },
          }
        : { kind: 'create', body: { ...applies, term: String(form.term).trim() } },
    );
  }

  return (
    <Overlay
      id="term-drawer"
      title={term ? '금칙어 고치기' : '금칙어 추가'}
      onClose={onClose}
      busy={pending}
      footer={
        <Button type="submit" form="term-form" disabled={pending}>
          {pending ? '저장하는 중' : term ? '저장' : '추가'}
        </Button>
      }
    >
      <form
        id="term-form"
        aria-label={term ? '금칙어 고치기' : '금칙어 추가'}
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        {term ? (
          <p className="text-body text-fg-neutral">
            <strong>{term.term}</strong> · {TERM_CATEGORY_LABELS[term.category]}
          </p>
        ) : (
          <>
            <TextField
              id="term-text"
              name="term"
              label="말"
              hint="띄어쓰기와 기호는 빼고 비교합니다."
              autoComplete="off"
              required
              {...TERM_TEXT_INPUT}
            />
            <SelectField
              id="term-category"
              label="분류"
              value={category}
              onChange={(event) => setCategory(event.target.value as ModerationTerm['category'])}
            >
              {options(TERM_CATEGORY_LABELS)}
            </SelectField>
          </>
        )}
        <SelectField
          id="term-match"
          name="matchMode"
          label="비교 방식"
          defaultValue={term?.matchMode ?? 'INCLUDES'}
        >
          {options(TERM_MATCH_LABELS)}
        </SelectField>
        {reserved ? (
          <p className="text-caption text-fg-description">
            예약 닉네임은 닉네임에만 적용합니다. 회원이 그 이름을 쓰지 못합니다.
          </p>
        ) : (
          <SelectField
            id="term-surface"
            name="surface"
            label="막는 곳"
            defaultValue={term?.surface ?? 'ALL'}
          >
            {options(TERM_SURFACE_LABELS)}
          </SelectField>
        )}
        {term ? (
          <SelectField
            id="term-active"
            name="isActive"
            label="사용"
            defaultValue={String(term.isActive)}
          >
            <option value="true">사용</option>
            <option value="false">사용 안 함</option>
          </SelectField>
        ) : null}
        <SelectField id="term-reason" name="reason" label="사유" required defaultValue="">
          <option value="" disabled>
            사유를 고르세요
          </option>
          {options(TERM_REASON_LABELS)}
        </SelectField>
        <p className="text-caption text-fg-description">
          저장하기 전에 passkey로 다시 확인합니다. 저장하면 모든 닉네임을 다시 검사하고, 이미 쓰는
          닉네임은 바꾸지 않고 닉네임 검토에 올립니다.
        </p>
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
