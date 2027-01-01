'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { MemberFeedbackNotesResponse } from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';

export type FeedbackNote = MemberFeedbackNotesResponse['periods'][number]['notes'][number];

/**
 * What members wrote in one ended period, for the owner only (operator-access.md OA-R9). A note says neither who wrote it
 * nor when, and one that names somebody can be deleted by itself.
 */
export function FeedbackNotes({
  id,
  title,
  notes,
}: {
  readonly id: string;
  readonly title: string;
  readonly notes: readonly FeedbackNote[];
}) {
  const router = useRouter();
  const failure = useFailure();
  const [asked, setAsked] = useState<FeedbackNote | null>(null);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<ResultMessage | null>(null);
  const [done, setDone] = useState<ResultMessage | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  // The row whose button opened the confirmation is gone, so the result takes the focus.
  useEffect(() => {
    if (done) doneRef.current?.focus({ preventScroll: true });
  }, [done]);

  function ask(note: FeedbackNote) {
    setRefusal(null);
    setDone(null);
    setAsked(note);
  }

  async function remove(note: FeedbackNote) {
    if (pending) return;
    setPending(true);
    setRefusal(null);
    const result = await postBff(`/api/member-feedback/notes/${note.id}/delete`);
    setPending(false);
    // A note that is gone already is what was asked for.
    if (!result.ok && result.code !== 'not_found') return setRefusal(failure(result.code));
    setAsked(null);
    setDone(success('글을 지웠습니다.'));
    router.refresh();
  }

  return (
    <Card id={id} title={title} flush>
      {done ? (
        <div className="px-card pb-stack">
          <Notice tone={done.tone} role={done.role} focusRef={doneRef}>
            {done.text}
          </Notice>
        </div>
      ) : null}
      {notes.length ? (
        <ul className="divide-y divide-stroke-row border-t border-stroke-subtle">
          {notes.map((note) => (
            <li
              key={note.id}
              className="flex items-start justify-between gap-4 px-cell-x py-cell-y"
            >
              <p
                id={`note-${note.id}`}
                className="min-w-0 text-table wrap-anywhere whitespace-pre-line text-fg-neutral"
              >
                {note.body}
              </p>
              <button
                type="button"
                aria-describedby={`note-${note.id}`}
                onClick={() => ask(note)}
                className="shrink-0 rounded-control text-table whitespace-nowrap text-fg-description underline underline-offset-4 hover:text-fg-neutral focus-ring"
              >
                지우기
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-stroke-subtle px-card py-4 text-body text-fg-description">
          남아 있는 글이 없습니다.
        </p>
      )}
      {asked ? (
        <Overlay
          id={`${id}-delete`}
          variant="confirm"
          title="글 지우기"
          description="지운 글은 되돌릴 수 없습니다."
          busy={pending}
          onClose={() => setAsked(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void remove(asked)}>
              지우기
            </Button>
          }
        >
          <blockquote className="border-l-2 border-stroke-subtle pl-3 text-body wrap-anywhere whitespace-pre-line text-fg-description">
            {asked.body}
          </blockquote>
          {refusal ? (
            <Notice tone={refusal.tone} role={refusal.role}>
              {refusal.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
    </Card>
  );
}
