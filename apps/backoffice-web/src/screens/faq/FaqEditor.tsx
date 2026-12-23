'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { BackofficeFaqArticleDetailResponse } from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import {
  FAQ_STATE_LABELS,
  FAQ_SURFACE_LABELS,
  faqState,
  SUPPORT_CATEGORY_LABELS,
} from '@/ui/labels';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { FAQ_STATE_MEANING, StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import {
  draftProblems,
  faqContent,
  faqForm,
  NOWHERE,
  publishedProblems,
  type FaqArticle,
  type FaqForm,
} from './faq-form';
import { FaqFields } from './FaqFields';

const serialized = (form: FaqForm) => JSON.stringify(faqContent(form));
const isNewer = (next: FaqArticle, than: FaqArticle) =>
  Date.parse(next.updatedAt) > Date.parse(than.updatedAt);

function places({ placements }: FaqArticle): string {
  if (placements.length === 0) return '없음';
  return placements
    .map(({ surface, sortOrder }) => `${FAQ_SURFACE_LABELS[surface]}(순서 ${sortOrder})`)
    .join(', ');
}

/**
 * One FAQ article (README §12, design guide ④ form): a draft is written and published; a published one is changed in
 * place or taken down, which makes it a draft again. What members read changes only after a passkey (OA-R4). Every write
 * names the version this screen shows, and the API refuses one over a version it has not shown.
 */
export function FaqEditor({
  article,
  canEdit,
  canPublish,
}: {
  readonly article: FaqArticle;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
}) {
  const router = useRouter();
  const failure = useFailure();
  // The article the form builds on: what the page read or, when newer, what this screen's last write answered.
  const [base, setBase] = useState(article);
  const [form, setForm] = useState(() => faqForm(article));
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmationFailure, setConfirmationFailure] = useState<ResultMessage | null>(null);
  // Publishing and taking down remove their own button: focus waits on the result (design guide ④).
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);

  const dirtyNow = serialized(form) !== serialized(faqForm(base));
  if (isNewer(article, base) && !dirtyNow) {
    setBase(article);
    setForm(faqForm(article));
  }
  const { published } = base;
  const editable = published ? canPublish : canEdit;
  const dirty = editable && dirtyNow;
  const leaveDialog = useLeaveGuard(dirty);
  const state = faqState(base);

  function take(next: FaqArticle, sent: FaqForm) {
    setBase(next);
    // Keep what the operator typed while the save was on its way.
    setForm((typed) => (typed === sent ? faqForm(next) : typed));
    router.refresh();
  }

  async function save() {
    if (!editable || !dirty || pending) return;
    const problems = published ? publishedProblems(form) : draftProblems(form);
    if (problems.length > 0) {
      setMessage(failureText(`저장할 수 없습니다. ${problems.join(' ')}`));
      return;
    }
    setPending(true);
    setMessage(null);
    const content = { ...faqContent(form), expectedUpdatedAt: base.updatedAt };
    const result = published
      ? await withReauthentication(() =>
          postBff<BackofficeFaqArticleDetailResponse>(
            `/api/faq/articles/${base.id}/published`,
            content,
          ),
        )
      : await postBff<BackofficeFaqArticleDetailResponse>(`/api/faq/articles/${base.id}`, content);
    setPending(false);
    if (!result.ok) {
      setMessage(failure(result.code));
      return;
    }
    take(result.data.article, form);
    setMessage(
      success(
        published
          ? 'FAQ를 고쳤습니다. 회원 화면에는 30초 안에 바뀝니다.'
          : '초안을 저장했습니다. 게시하기 전에는 회원에게 보이지 않습니다.',
      ),
    );
  }

  async function setPublication(next: boolean) {
    if (pending) return;
    setPending(true);
    setMessage(null);
    setConfirmationFailure(null);
    const result = await withReauthentication(() =>
      postBff<BackofficeFaqArticleDetailResponse>(`/api/faq/articles/${base.id}/publication`, {
        published: next,
        expectedUpdatedAt: base.updatedAt,
      }),
    );
    setPending(false);
    if (!result.ok) {
      setConfirmationFailure(failure(result.code));
      return;
    }
    setConfirming(false);
    focusResult.current = true;
    take(result.data.article, form);
    setMessage(
      success(
        next
          ? 'FAQ를 게시했습니다. 회원 화면에는 30초 안에 보입니다.'
          : 'FAQ를 내렸습니다. 회원 화면에서는 30초 안에 사라지고, 다시 초안이 됐습니다.',
      ),
    );
  }

  function ask() {
    setConfirmationFailure(null);
    setConfirming(true);
  }

  return (
    <>
      <PageHeader
        title={published ? 'FAQ' : 'FAQ 초안'}
        meta={
          <>
            마지막 저장 <TimeText text={formatKstDetail(base.updatedAt)} />
          </>
        }
        actions={
          editable ? (
            <Button disabled={pending || !dirty} onClick={() => void save()}>
              {published ? '게시한 FAQ 고치기' : '저장'}
            </Button>
          ) : (
            <TextLink href="/faq" className="text-body">
              FAQ 목록 보기
            </TextLink>
          )
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <Card
        id="faq-state"
        title="상태"
        action={
          <StatusBadge meaning={FAQ_STATE_MEANING[state]}>{FAQ_STATE_LABELS[state]}</StatusBadge>
        }
      >
        <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
          <dt className="font-semibold text-fg-muted">분류</dt>
          <dd className="text-fg-neutral">{SUPPORT_CATEGORY_LABELS[base.category]}</dd>
          <dt className="font-semibold text-fg-muted">{published ? '보이는 곳' : '보일 곳'}</dt>
          <dd className="text-fg-neutral tabular-nums">{places(base)}</dd>
          <dt className="font-semibold text-fg-muted">만든 때</dt>
          <dd className="text-fg-neutral tabular-nums">
            <TimeText text={formatKstDetail(base.createdAt)} />
          </dd>
        </dl>
        {published && canPublish ? (
          <>
            <p className="text-caption text-fg-muted">
              고치면 바로 공개된 내용이 바뀌고, 회원 화면에는 길어야 30초 늦게 반영됩니다. 고치거나
              내리기 전에 passkey로 다시 확인합니다.
            </p>
            {dirty ? (
              <p className="text-caption text-fg-warning">
                저장하지 않은 변경이 있습니다. 저장하거나 되돌린 뒤 내리세요.
              </p>
            ) : null}
            <Button tone="danger" disabled={pending || dirty} className="self-start" onClick={ask}>
              FAQ 내리기
            </Button>
          </>
        ) : null}
        {editable ? null : (
          <p className="text-caption text-fg-muted">
            {published
              ? '게시 중인 FAQ는 FAQ 게시 권한이 있는 운영자가 고치거나 내립니다.'
              : '초안은 FAQ 편집 권한이 있는 운영자가 고칩니다.'}
          </p>
        )}
      </Card>
      {/* No form: Enter in a field never sends a change members would read. */}
      <fieldset disabled={!editable} aria-label="FAQ 내용" className="contents">
        <FaqFields form={form} onChange={setForm} />
      </fieldset>
      {!published && canPublish ? (
        <Card id="faq-publish" title="게시">
          <p className="text-body text-fg-description">
            게시하면 바로 모든 사람에게 공개되고, 회원 화면에는 30초 안에 보입니다. 게시 전에
            passkey로 다시 확인합니다.
          </p>
          {dirty ? (
            <p className="text-caption text-fg-warning">
              저장하지 않은 변경이 있습니다. 저장한 뒤 게시하세요.
            </p>
          ) : base.placements.length === 0 ? (
            <p className="text-caption text-fg-warning">{NOWHERE} 저장한 뒤 게시할 수 있습니다.</p>
          ) : null}
          <Button
            tone="secondary"
            disabled={pending || dirty || base.placements.length === 0}
            className="self-start"
            onClick={ask}
          >
            게시
          </Button>
        </Card>
      ) : null}
      {confirming ? (
        <Overlay
          id="faq-publication-confirm"
          variant="confirm"
          title={published ? 'FAQ 내리기' : 'FAQ 게시'}
          description={
            published
              ? '고객센터와 랜딩에서 30초 안에 사라집니다. 내린 FAQ는 초안으로 돌아가고, 고쳐서 다시 게시할 수 있습니다.'
              : '로그인하지 않은 사람도 볼 수 있게 공개합니다. 게시한 뒤에도 고치거나 내릴 수 있습니다.'
          }
          busy={pending}
          onClose={() => setConfirming(false)}
          footer={
            <Button
              tone={published ? 'danger-solid' : 'primary'}
              disabled={pending}
              onClick={() => void setPublication(!published)}
            >
              {published ? '내리기' : '게시하기'}
            </Button>
          }
        >
          <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
            <dt className="font-semibold text-fg-muted">질문</dt>
            <dd className="text-fg-neutral wrap-anywhere">{base.question}</dd>
            <dt className="font-semibold text-fg-muted">{published ? '보이는 곳' : '보일 곳'}</dt>
            <dd className="text-fg-neutral tabular-nums">{places(base)}</dd>
          </dl>
          {confirmationFailure ? (
            <Notice tone={confirmationFailure.tone} role={confirmationFailure.role}>
              {confirmationFailure.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
      {leaveDialog}
    </>
  );
}
