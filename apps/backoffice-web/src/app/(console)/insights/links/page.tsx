import { promotionLinkListResponseSchema } from '@repo/product-metrics-contract';
import { LinksScreen } from '@/screens/product-metrics/LinksScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function PromotionLinksPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:metrics:read')) return <Forbidden title="홍보 링크" />;
  const links = await readBackoffice('/promotion-links', promotionLinkListResponseSchema);
  if (links.kind === 'forbidden') return <Forbidden title="홍보 링크" />;
  return (
    <LinksScreen
      list={links.data}
      canWrite={hasPermission(session, 'admin:promotion-link:write')}
    />
  );
}
