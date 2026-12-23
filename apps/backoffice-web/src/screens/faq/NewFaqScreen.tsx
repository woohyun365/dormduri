'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { BackofficeFaqArticleDetailResponse } from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { Button } from '@/ui/Button';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, useFailure, type ResultMessage } from '@/ui/result-message';
import { draftProblems, EMPTY_FAQ_FORM, faqContent } from './faq-form';
import { FaqFields } from './FaqFields';

/** A new FAQ article. It opens as a draft once saved. */
export function NewFaqScreen() {
  const router = useRouter();
  const failure = useFailure();
  const [form, setForm] = useState(EMPTY_FAQ_FORM);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const dirty = !created && JSON.stringify(form) !== JSON.stringify(EMPTY_FAQ_FORM);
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
    const result = await postBff<BackofficeFaqArticleDetailResponse>(
      '/api/faq/articles',
      faqContent(form),
    );
    setPending(false);
    if (!result.ok) {
      setMessage(failure(result.code));
      return;
    }
    setCreated(true);
    router.push(`/faq/${result.data.article.id}` as Route);
  }

  return (
    <>
      <PageHeader
        title="새 FAQ"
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
      <fieldset aria-label="FAQ 내용" className="contents">
        <FaqFields form={form} onChange={setForm} />
      </fieldset>
      {leaveDialog}
    </>
  );
}
