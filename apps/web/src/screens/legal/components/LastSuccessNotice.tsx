import { formatLegalCheckedAt } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';
import { Notice } from '@/screens/ui/legal';

// Over a page drawn from the copy this server kept from the API's last answer: what is shown, and when it was checked.
export function LastSuccessNotice({ checkedAt }: { checkedAt: string }) {
  return (
    <Notice label={legalScreenCopy.noticeLabel.INFO} role="status">
      {legalScreenCopy.lastSuccessNotice}
      <span className="mt-1 block">
        <strong className="mr-2 font-bold">{legalScreenCopy.checkedAtLabel}</strong>
        {formatLegalCheckedAt(checkedAt)}
      </span>
    </Notice>
  );
}
