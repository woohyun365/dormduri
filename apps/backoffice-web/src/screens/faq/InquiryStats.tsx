import type { Route } from 'next';
import type { BackofficeSupportInquiryStatsResponse } from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstShort } from '@/ui/format';
import { FAQ_STATE_LABELS, faqState, SUPPORT_CATEGORY_LABELS } from '@/ui/labels';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { faqListHref, STATS_DAYS, type FaqListAddress } from './faq-list-address';

export type InquiryStatsData = BackofficeSupportInquiryStatsResponse;

/**
 * How many inquiries came in a period, for each category and for each article the member opened last before writing.
 * Counts only: nothing here names an inquiry or a member (README §12).
 */
export function InquiryStats({
  stats,
  address,
}: {
  readonly stats: InquiryStatsData;
  readonly address: FaqListAddress;
}) {
  return (
    <Card
      id="faq-inquiries"
      title="문의 수"
      action={
        <StatusFilter
          label="문의 수를 세는 기간"
          items={STATS_DAYS.map((days) => ({
            key: days,
            label: `${days}일`,
            href: faqListHref({ ...address, days }),
            current: Number(days) === stats.days,
          }))}
        />
      }
    >
      <p className="text-caption text-fg-muted">
        <TimeText text={formatKstShort(stats.from)} />
        부터 <TimeText text={formatKstShort(stats.to)} />
        까지(KST) 받은 문의입니다. FAQ를 펼쳐 본 뒤 남긴 문의는 마지막으로 펼친 FAQ에 셉니다.
      </p>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <TableRegion label="분류별 문의 수">
          <table className="w-full border-y border-stroke-subtle">
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  분류
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  문의
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stroke-row">
              {stats.categories.map(({ category, ticketCount }) => (
                <tr key={category}>
                  <td className={TD}>{SUPPORT_CATEGORY_LABELS[category]}</td>
                  <td className={`${TD} text-right tabular-nums`}>{ticketCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableRegion>
        {stats.faqArticles.length === 0 ? (
          <p className="text-body text-fg-description">
            이 기간에 FAQ를 보고 남긴 문의가 없습니다.
          </p>
        ) : (
          <TableRegion label="FAQ별 문의 수">
            <table className="w-full border-y border-stroke-subtle">
              <thead>
                <tr>
                  <th scope="col" className={TH}>
                    FAQ
                  </th>
                  <th scope="col" className={TH}>
                    상태
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    문의
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {stats.faqArticles.map((article) => (
                  <tr key={article.articleId}>
                    <td className={`${TD} min-w-40 wrap-anywhere`}>
                      <TextLink href={`/faq/${article.articleId}` as Route}>
                        {article.question}
                      </TextLink>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {FAQ_STATE_LABELS[faqState(article)]}
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{article.ticketCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
        )}
      </div>
    </Card>
  );
}
