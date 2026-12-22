'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { BackofficeNoticeDetailResponse } from '@repo/shared/backoffice';
import { postBff, type BffResult } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import { NOTICE_SEVERITY_LABELS, NOTICE_STAGE_LABELS } from '@/ui/labels';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { noticeStage } from '@/ui/notice-stage';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { NOTICE_STAGE_MEANING, StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import {
  contentBody,
  draftProblems,
  fromKstInput,
  maintenanceOver,
  noticeForm,
  publicationProblems,
  publishedProblems,
  type NoticeDetail,
  type NoticeForm,
} from './notice-form';
import { NoticeFields } from './NoticeFields';
import { NoticePreview } from './NoticePreview';

const TIMES_REFUSED =
  '게시 시작이나 게시 끝이 지금 시각에 맞지 않아 처리하지 않았습니다. 시각을 다시 확인하세요.';

const serialized = (form: NoticeForm) =>
  JSON.stringify({ ...contentBody(form), startsAt: form.startsAt });

type Confirmation = 'publish' | 'withdraw' | 'discard';

/**
 * One notice in its stage (README §9, design guide ④ form): a draft is written, discarded or published; a scheduled or
 * live notice is changed in place, cancelled or withdrawn; an ended or withdrawn one is read, and copied into a new
 * draft. What members read changes only after a passkey (OA-R4). The stage is as of the server that drew the page; the
 * API judges each action again.
 */
export function NoticeEditor({
  notice,
  canEdit,
  canPublish,
  renderedAt,
}: {
  readonly notice: NoticeDetail;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly renderedAt: string;
}) {
  const router = useRouter();
  const failure = useFailure();
  // The notice the form builds on: what the page read or, when newer, what this screen's last write answered. Its
  // revision goes with every write, so the API refuses one over a change this screen has not shown.
  const [base, setBase] = useState(notice);
  const [form, setForm] = useState(() => noticeForm(notice));
  const [baseline, setBaseline] = useState(() => serialized(noticeForm(notice)));
  // A notice published from here starts at the database's now, which may be after the page was drawn.
  const [publishedNow, setPublishedNow] = useState<string | null>(null);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmationFailure, setConfirmationFailure] = useState<ResultMessage | null>(null);
  // An action that changes the stage removes its own button: focus waits on the result (design guide ④).
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);

  const dirtyNow = serialized(form) !== baseline;
  if (notice.revision > base.revision && !dirtyNow) {
    setBase(notice);
    setForm(noticeForm(notice));
    setBaseline(serialized(noticeForm(notice)));
  }
  const current = notice.revision > base.revision ? notice : base;
  const now =
    publishedNow !== null && Date.parse(publishedNow) > Date.parse(renderedAt)
      ? publishedNow
      : renderedAt;
  const stage = noticeStage(current, now);
  const isDraft = stage === 'draft';
  const isPublished = stage === 'scheduled' || stage === 'live';
  const editable = (isDraft && canEdit) || (isPublished && canPublish);
  const dirty = editable && dirtyNow;
  const leaveDialog = useLeaveGuard(dirty);

  const blocked = isDraft ? publicationProblems(base, now) : [];

  function take(next: NoticeDetail, sent: NoticeForm) {
    setBase(next);
    setBaseline(serialized(noticeForm(next)));
    // Keep what the operator typed while the save was on its way.
    setForm((typed) => (typed === sent ? noticeForm(next) : typed));
    router.refresh();
  }

  function refused(
    result: Extract<BffResult<unknown>, { ok: false }> | { code: 'passkey_cancelled' },
  ) {
    return result.code === 'invalid_request' ? failureText(TIMES_REFUSED) : failure(result.code);
  }

  async function save() {
    if (!editable || !dirty || pending) return;
    const problems = isDraft
      ? draftProblems(form)
      : publishedProblems(form, base.publishedAt, new Date().toISOString());
    if (problems.length > 0) {
      setMessage(failureText(`저장할 수 없습니다. ${problems.join(' ')}`));
      return;
    }
    setPending(true);
    setMessage(null);
    const content = { ...contentBody(form), revision: base.revision };
    if (isDraft) {
      const result = await postBff<BackofficeNoticeDetailResponse>(`/api/notices/${base.id}`, {
        ...content,
        publishedAt: fromKstInput(form.startsAt),
      });
      setPending(false);
      if (!result.ok) {
        setMessage(failure(result.code));
        return;
      }
      take(result.data.notice, form);
      setMessage(success('초안을 저장했습니다. 게시하기 전에는 회원에게 보이지 않습니다.'));
      return;
    }
    const result = await withReauthentication(() =>
      postBff<BackofficeNoticeDetailResponse>(`/api/notices/${base.id}/published`, content),
    );
    setPending(false);
    if (!result.ok) {
      setMessage(refused(result));
      return;
    }
    take(result.data.notice, form);
    setMessage(
      success(
        stage === 'live'
          ? '공지를 고쳤습니다. 회원 화면에는 30초 안에 바뀝니다.'
          : '예약한 공지를 고쳤습니다.',
      ),
    );
  }

  /** A change of stage behind a passkey; the answer is the notice in its new stage. */
  async function move(
    path: 'publish' | 'cancel-schedule' | 'withdraw',
    body: object,
    done: (next: NoticeDetail) => string,
    onRefusal: (message: ResultMessage) => void,
  ) {
    if (pending) return;
    setPending(true);
    setMessage(null);
    setConfirmationFailure(null);
    const result = await withReauthentication(() =>
      postBff<BackofficeNoticeDetailResponse>(`/api/notices/${base.id}/${path}`, {
        revision: base.revision,
        ...body,
      }),
    );
    setPending(false);
    if (!result.ok) {
      onRefusal(refused(result));
      return;
    }
    setConfirmation(null);
    if (path === 'publish' && base.publishedAt === null) {
      setPublishedNow(result.data.notice.publishedAt);
    }
    focusResult.current = true;
    take(result.data.notice, form);
    setMessage(success(done(result.data.notice)));
  }

  const publish = () =>
    move(
      'publish',
      { publishedAt: base.publishedAt },
      (next) =>
        base.publishedAt === null
          ? '공지를 게시했습니다. 회원 화면에는 30초 안에 보입니다.'
          : `공지를 예약했습니다. ${formatKstDetail(next.publishedAt)}에 보입니다.`,
      setConfirmationFailure,
    );
  const cancelSchedule = () =>
    move(
      'cancel-schedule',
      {},
      () => '예약을 취소했습니다. 초안으로 돌아갔고 회원에게 보이지 않습니다.',
      setMessage,
    );
  const withdraw = () =>
    move(
      'withdraw',
      {},
      () => '공지를 내렸습니다. 회원 화면에서는 30초 안에 사라집니다.',
      setConfirmationFailure,
    );

  async function discard() {
    if (pending) return;
    setPending(true);
    setConfirmationFailure(null);
    const result = await postBff(`/api/notices/${base.id}/discard`, { revision: base.revision });
    setPending(false);
    if (!result.ok) {
      setConfirmationFailure(failure(result.code));
      return;
    }
    router.push('/notices');
  }

  function ask(next: Confirmation) {
    setConfirmationFailure(null);
    setConfirmation(next);
  }

  const confirmationResult = confirmationFailure ? (
    <Notice tone={confirmationFailure.tone} role={confirmationFailure.role}>
      {confirmationFailure.text}
    </Notice>
  ) : null;

  return (
    <>
      <PageHeader
        title={isDraft ? '공지 초안' : '공지'}
        meta={
          <>
            판 번호 {current.revision} · 마지막 저장{' '}
            <TimeText text={formatKstDetail(current.updatedAt)} />
          </>
        }
        actions={
          editable ? (
            <Button disabled={pending || !dirty} onClick={() => void save()}>
              {isDraft ? '저장' : '게시한 공지 고치기'}
            </Button>
          ) : null
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <Card
        id="notice-state"
        title="상태"
        action={
          <StatusBadge meaning={NOTICE_STAGE_MEANING[stage]}>
            {NOTICE_STAGE_LABELS[stage]}
          </StatusBadge>
        }
      >
        <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
          <dt className="font-semibold text-fg-muted">중요도</dt>
          <dd className="text-fg-neutral">{NOTICE_SEVERITY_LABELS[current.severity]}</dd>
          <dt className="font-semibold text-fg-muted">{isDraft ? '예정한 시작' : '게시 시작'}</dt>
          <dd className="text-fg-neutral tabular-nums">
            {current.publishedAt === null ? (
              '정하지 않음(게시할 때 바로)'
            ) : (
              <TimeText text={formatKstDetail(current.publishedAt)} />
            )}
          </dd>
          <dt className="font-semibold text-fg-muted">게시 끝</dt>
          <dd className="text-fg-neutral tabular-nums">
            {current.expiresAt === null ? (
              '없음(내릴 때까지)'
            ) : (
              <TimeText text={formatKstDetail(current.expiresAt)} />
            )}
          </dd>
          {current.withdrawnAt !== null ? (
            <>
              <dt className="font-semibold text-fg-muted">내린 때</dt>
              <dd className="text-fg-neutral tabular-nums">
                <TimeText text={formatKstDetail(current.withdrawnAt)} />
              </dd>
            </>
          ) : null}
          <dt className="font-semibold text-fg-muted">만든 사람</dt>
          <dd className="text-fg-neutral wrap-anywhere">{current.createdByName ?? '—'}</dd>
          <dt className="font-semibold text-fg-muted">마지막으로 고친 사람</dt>
          <dd className="text-fg-neutral wrap-anywhere">{current.updatedByName ?? '—'}</dd>
        </dl>
        {isPublished && canPublish ? (
          <>
            <p className="text-caption text-fg-muted">
              고친 내용과 내린 공지는 회원 화면에 길어야 30초 늦게 반영됩니다. 이미 닫은 회원에게는
              고친 공지가 띠와 창에 다시 뜨지 않으므로, 다시 알려야 하면 새 공지로 올립니다.
            </p>
            {stage === 'scheduled' ? (
              <Button
                tone="secondary"
                disabled={pending}
                className="self-start"
                onClick={() => void cancelSchedule()}
              >
                예약 취소
              </Button>
            ) : (
              <Button
                tone="danger"
                disabled={pending}
                className="self-start"
                onClick={() => ask('withdraw')}
              >
                공지 내리기
              </Button>
            )}
          </>
        ) : null}
        {!isDraft && !isPublished ? (
          <>
            <p className="text-body text-fg-description">
              {stage === 'withdrawn' ? '내린 공지입니다.' : '게시가 끝난 공지입니다.'} 고치거나 다시
              게시하지 않습니다. 다시 알려야 하면 새 공지로 올립니다.
            </p>
            {canEdit ? (
              <TextLink
                href={{ pathname: '/notices/new', query: { from: current.id } }}
                className="self-start text-body"
              >
                이 내용으로 새 초안 만들기
              </TextLink>
            ) : null}
          </>
        ) : null}
      </Card>
      {/* No form: Enter in a field never sends a change members would read. */}
      <fieldset disabled={!editable} aria-label="공지 내용" className="contents">
        <NoticeFields form={form} startEditable={isDraft} onChange={setForm} />
      </fieldset>
      <NoticePreview form={form} />
      {isDraft && (canPublish || canEdit) ? (
        <Card id="notice-publish" title="게시">
          <p className="text-body text-fg-description">
            {base.publishedAt === null ? (
              '게시하면 바로 모든 회원에게 공개되고, 회원 화면에는 30초 안에 보입니다.'
            ) : (
              <>
                게시하면 <TimeText text={formatKstDetail(base.publishedAt)} />에 보이도록
                예약됩니다.
              </>
            )}{' '}
            게시 전에 passkey로 다시 확인합니다.
          </p>
          {dirty ? (
            <p className="text-caption text-fg-warning">
              저장하지 않은 변경이 있습니다. 저장한 뒤 게시하세요.
            </p>
          ) : (
            blocked.map((problem) => (
              <p key={problem} className="text-caption text-fg-warning">
                {problem}
              </p>
            ))
          )}
          <div className="flex flex-wrap items-center gap-2">
            {canPublish ? (
              <Button
                tone="secondary"
                disabled={pending || dirty || blocked.length > 0}
                onClick={() => ask('publish')}
              >
                {base.publishedAt === null ? '지금 게시' : '게시 예약'}
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                tone="danger"
                disabled={pending}
                className="ml-auto"
                onClick={() => ask('discard')}
              >
                초안 버리기
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}
      {confirmation === 'publish' ? (
        <Overlay
          id="notice-publish-confirm"
          variant="confirm"
          title={base.publishedAt === null ? '지금 게시' : '게시 예약'}
          description={
            base.publishedAt === null
              ? '모든 회원에게 공개합니다. 게시한 뒤에는 고치거나 내릴 수 있지만 초안으로 되돌리거나 지울 수는 없습니다.'
              : '게시 시작부터 모든 회원에게 공개합니다. 시작 전에는 예약을 취소할 수 있고, 시작한 뒤에는 고치거나 내리는 것만 할 수 있습니다.'
          }
          busy={pending}
          onClose={() => setConfirmation(null)}
          footer={
            <Button disabled={pending} onClick={() => void publish()}>
              {base.publishedAt === null ? '게시하기' : '예약하기'}
            </Button>
          }
        >
          <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
            <dt className="font-semibold text-fg-muted">제목</dt>
            <dd className="text-fg-neutral wrap-anywhere">{base.title}</dd>
            <dt className="font-semibold text-fg-muted">중요도</dt>
            <dd className="text-fg-neutral">{NOTICE_SEVERITY_LABELS[base.severity]}</dd>
            <dt className="font-semibold text-fg-muted">게시 시작</dt>
            <dd className="text-fg-neutral tabular-nums">
              {base.publishedAt === null ? (
                '지금'
              ) : (
                <TimeText text={formatKstDetail(base.publishedAt)} />
              )}
            </dd>
          </dl>
          {maintenanceOver(base, now) ? (
            <Notice tone="warning" role="status">
              공지가 보이기 시작할 때는 점검이 이미 끝난 뒤입니다. 시각이 맞는지 확인하세요.
            </Notice>
          ) : null}
          {confirmationResult}
        </Overlay>
      ) : null}
      {confirmation === 'withdraw' ? (
        <Overlay
          id="notice-withdraw-confirm"
          variant="confirm"
          title="공지 내리기"
          description="회원 화면에서 30초 안에 사라지고, 내린 공지는 다시 게시할 수 없습니다. 다시 알려야 하면 새 공지로 올립니다."
          busy={pending}
          onClose={() => setConfirmation(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void withdraw()}>
              내리기
            </Button>
          }
        >
          {confirmationResult}
        </Overlay>
      ) : null}
      {confirmation === 'discard' ? (
        <Overlay
          id="notice-discard-confirm"
          variant="confirm"
          title="초안 버리기"
          description="버린 초안은 지워져 되돌릴 수 없습니다."
          busy={pending}
          onClose={() => setConfirmation(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void discard()}>
              버리기
            </Button>
          }
        >
          {confirmationResult}
        </Overlay>
      ) : null}
      {leaveDialog}
    </>
  );
}
