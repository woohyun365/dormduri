import {
  backofficeFaqArticleListResponseSchema,
  backofficeSupportInquiryStatsResponseSchema,
} from '@repo/shared/backoffice';
import {
  DEFAULT_STATS_DAYS,
  faqListQuery,
  readFaqListAddress,
} from '@/screens/faq/faq-list-address';
import { FaqListScreen } from '@/screens/faq/FaqListScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function FaqPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  const canEdit = hasPermission(session, 'admin:faq:edit');
  if (!canEdit && !hasPermission(session, 'admin:faq:publish')) {
    return <Forbidden title="FAQ" />;
  }
  const address = readFaqListAddress(flatSearchParams(await searchParams));
  const [articles, stats] = await Promise.all([
    readBackoffice(
      '/faq/articles',
      backofficeFaqArticleListResponseSchema,
      toSearchParams(faqListQuery(address)),
    ),
    canEdit
      ? readBackoffice(
          '/faq/inquiry-stats',
          backofficeSupportInquiryStatsResponseSchema,
          toSearchParams({ days: address.days ?? DEFAULT_STATS_DAYS }),
        )
      : null,
  ]);
  if (articles.kind === 'forbidden') {
    return <Forbidden title="FAQ" />;
  }
  return (
    <FaqListScreen
      articles={articles.data.articles}
      canEdit={canEdit}
      address={address}
      stats={stats?.kind === 'ok' ? stats.data : null}
    />
  );
}
