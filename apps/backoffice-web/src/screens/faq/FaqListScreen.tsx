'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { BackofficeFaqArticleListResponse } from '@repo/shared/backoffice';
import { supportFaqSurfaceSchema, supportTicketCategorySchema } from '@repo/shared/support';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort } from '@/ui/format';
import { Icon } from '@/ui/icons';
import {
  FAQ_STATE_LABELS,
  FAQ_SURFACE_LABELS,
  faqState,
  SUPPORT_CATEGORY_LABELS,
} from '@/ui/labels';
import { PageHeader } from '@/ui/PageHeader';
import { FAQ_STATE_MEANING, StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { orderOn } from './faq-form';
import { faqListHref, type FaqListAddress } from './faq-list-address';
import { InquiryStats, type InquiryStatsData } from './InquiryStats';

const STATE_FILTERS = [
  { published: undefined, label: '전체' },
  { published: 'true', label: FAQ_STATE_LABELS.published },
  { published: 'false', label: FAQ_STATE_LABELS.draft },
] as const;

/**
 * FAQ articles as a list with filters (design guide ④), in the order members see them, with the counts of the inquiries
 * they led to. The filters and the period are the URL query. An article opens in its own page.
 */
export function FaqListScreen({
  articles,
  canEdit,
  address,
  stats,
}: {
  readonly articles: BackofficeFaqArticleListResponse['articles'];
  readonly canEdit: boolean;
  readonly address: FaqListAddress;
  /** The counts need the edit permission; without it the page leaves them out. */
  readonly stats: InquiryStatsData | null;
}) {
  const router = useRouter();
  const { published, category, surface, days } = address;
  return (
    <>
      <PageHeader
        title="FAQ"
        meta={`이 목록 ${articles.length}개`}
        actions={
          canEdit ? (
            <Button onClick={() => router.push('/faq/new')}>
              <Icon name="plus" className="size-4" />새 FAQ 쓰기
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-3">
        <StatusFilter
          label="FAQ 상태"
          items={STATE_FILTERS.map((filter) => ({
            key: filter.label,
            label: filter.label,
            href: faqListHref({ ...address, published: filter.published }),
            current: filter.published === published,
          }))}
        />
        <StatusFilter
          label="보이는 곳"
          items={[undefined, ...supportFaqSurfaceSchema.options].map((option) => ({
            key: option ?? 'all',
            label: option ? FAQ_SURFACE_LABELS[option] : '모든 곳',
            href: faqListHref({ ...address, surface: option }),
            current: option === surface,
          }))}
        />
        <StatusFilter
          label="FAQ 분류"
          items={[undefined, ...supportTicketCategorySchema.options].map((option) => ({
            key: option ?? 'all',
            label: option ? SUPPORT_CATEGORY_LABELS[option] : '모든 분류',
            href: faqListHref({ ...address, category: option }),
            current: option === category,
          }))}
        />
      </div>
      {articles.length === 0 ? (
        published || category || surface ? (
          <EmptyState
            icon="faq"
            title="이 조건의 FAQ가 없습니다."
            action={
              <TextLink href={faqListHref({ days })} className="text-body">
                모든 FAQ 보기
              </TextLink>
            }
          />
        ) : (
          <EmptyState icon="faq" title="FAQ가 없습니다.">
            새 FAQ를 쓰면 초안으로 저장되고, 게시하기 전에는 회원에게 보이지 않습니다.
          </EmptyState>
        )
      ) : (
        <Card id="faq" flush>
          <TableRegion label="FAQ 목록">
            <table className="w-full min-w-160 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {['질문', '분류', '상태', '고객센터 순서', '랜딩 순서', '마지막 저장(KST)'].map(
                    (label) => (
                      <th key={label} scope="col" className={TH}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {articles.map((article) => {
                  const state = faqState(article);
                  return (
                    <tr key={article.id}>
                      <td className={`${TD} min-w-48 font-semibold wrap-anywhere`}>
                        <TextLink href={`/faq/${article.id}` as Route}>{article.question}</TextLink>
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        {SUPPORT_CATEGORY_LABELS[article.category]}
                      </td>
                      <td className={TD}>
                        <StatusBadge meaning={FAQ_STATE_MEANING[state]}>
                          {FAQ_STATE_LABELS[state]}
                        </StatusBadge>
                      </td>
                      <td className={`${TD} tabular-nums`}>
                        {orderOn(article, 'SUPPORT_CENTER') ?? '—'}
                      </td>
                      <td className={`${TD} tabular-nums`}>{orderOn(article, 'LANDING') ?? '—'}</td>
                      <td className={`${TD} tabular-nums`}>
                        <TimeText text={formatKstShort(article.updatedAt)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableRegion>
        </Card>
      )}
      {stats ? <InquiryStats stats={stats} address={address} /> : null}
    </>
  );
}
