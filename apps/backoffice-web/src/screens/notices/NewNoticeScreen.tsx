'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { BackofficeNoticeDetailResponse } from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { Button } from '@/ui/Button';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, useFailure, type ResultMessage } from '@/ui/result-message';
import {
  EMPTY_NOTICE_FORM,
  contentBody,
  copiedNoticeForm,
  draftProblems,
  fromKstInput,
  type NoticeDetail,
} from './notice-form';
import { NoticeFields } from './NoticeFields';
import { NoticePreview } from './NoticePreview';

/** A new notice draft, blank or with the text of an ended or withdrawn notice. It opens as a draft once saved. */
export function NewNoticeScreen({ source }: { readonly source: NoticeDetail | null }) {
  const router = useRouter();
  const failure = useFailure();
  const [initial] = useState(() => (source ? copiedNoticeForm(source) : EMPTY_NOTICE_FORM));
  const [form, setForm] = useState(initial);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const dirty = !created && JSON.stringify(form) !== JSON.stringify(initial);
  const leaveDialog = useLeaveGuard(dirty);

  async function save() {
    if (pending || created) return;
    const problems = draftProblems(form);
    if (problems.length > 0) {
      setMessage(failureText(`저장할 수 없습니다. ${problems.join(' ')}`));
      return;
    }
    setPending(true);
    setMessage(null);
    const result = await postBff<BackofficeNoticeDetailResponse>('/api/notices', {
      ...contentBody(form),
      publishedAt: fromKstInput(form.startsAt),
    });
    setPending(false);
    if (!result.ok) {
      setMessage(failure(result.code));
      return;
    }
    setCreated(true);
    router.push(`/notices/${result.data.notice.id}` as Route);
  }

  return (
    <>
      <PageHeader
        title="새 공지"
        meta="저장하면 초안이 되고, 게시하기 전에는 회원에게 보이지 않습니다."
        actions={
          <Button disabled={pending || created} onClick={() => void save()}>
            초안 저장
          </Button>
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role}>
          {message.text}
        </Notice>
      ) : null}
      {source ? (
        <Notice tone="info" role="status">
          앞 공지의 제목, 요약, 본문, 중요도를 가져왔습니다. 시각은 비어 있으니 새로 정하세요.
        </Notice>
      ) : null}
      <fieldset aria-label="공지 내용" className="contents">
        <NoticeFields form={form} startEditable onChange={setForm} />
      </fieldset>
      <NoticePreview form={form} />
      {leaveDialog}
    </>
  );
}
