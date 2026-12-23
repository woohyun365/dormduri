import { notFound } from 'next/navigation';
import { backofficeFaqArticleDetailResponseSchema } from '@repo/shared/backoffice';
import { FaqEditor } from '@/screens/faq/FaqEditor';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { isWordId } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function FaqArticlePage({
  params,
}: {
  readonly params: Promise<{ articleId: string }>;
}) {
  const { session } = await requireFullSession();
  const canEdit = hasPermission(session, 'admin:faq:edit');
  const canPublish = hasPermission(session, 'admin:faq:publish');
  if (!canEdit && !canPublish) {
    return <Forbidden title="FAQ" />;
  }
  const { articleId } = await params;
  if (!isWordId(articleId)) notFound();
  const detail = await readBackofficeTarget(
    `/faq/articles/${articleId}`,
    backofficeFaqArticleDetailResponseSchema,
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="FAQ" />;
  }
  return (
    <FaqEditor
      key={detail.data.article.id}
      article={detail.data.article}
      canEdit={canEdit}
      canPublish={canPublish}
    />
  );
}
