'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type {
  CreatePromotionLinkRequest,
  PromotionLink,
  PromotionLinkResponse,
} from '@repo/product-metrics-contract';
import { mayBeDone, postBff } from '@/client/bff-client';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { linkAddress } from './promotion-link-address';

export type LinkPanel =
  | { readonly kind: 'new' }
  | { readonly kind: 'shown'; readonly link: PromotionLink }
  | { readonly kind: 'ending'; readonly link: PromotionLink };

/** The one panel that is open, the requests of the screen and what came of them. */
export function usePromotionLinks() {
  const router = useRouter();
  const failure = useFailure();
  const [panel, setPanel] = useState<LinkPanel | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [panelMessage, setPanelMessage] = useState<ResultMessage | null>(null);

  function open(next: LinkPanel | null) {
    setPanelMessage(null);
    setPanel(next);
  }

  async function create(body: CreatePromotionLinkRequest) {
    setPending(true);
    setPanelMessage(null);
    const result = await postBff<PromotionLinkResponse>('/api/promotion-links', body);
    setPending(false);
    if (!result.ok) {
      setPanelMessage(
        result.code === 'conflict'
          ? failureText('이미 쓴 이름입니다. 링크에 붙는 이름을 바꾸세요.')
          : failure(result.code),
      );
      // The link may be made and only the answer lost: the list behind the panel says so.
      if (mayBeDone(result.code)) router.refresh();
      return;
    }
    setMessage(null);
    setPanel({ kind: 'shown', link: result.data.link });
    setPanelMessage(success('링크를 만들었습니다.'));
    router.refresh();
  }

  async function end(link: PromotionLink) {
    setPending(true);
    setPanelMessage(null);
    const result = await postBff<PromotionLinkResponse>(`/api/promotion-links/${link.id}/end`);
    setPending(false);
    if (!result.ok) {
      setPanelMessage(
        result.code === 'conflict' ? failureText('이미 끝낸 링크입니다.') : failure(result.code),
      );
      // It was ended elsewhere, or the answer was lost and it may be ended: the list says which.
      return router.refresh();
    }
    open(null);
    setMessage(success(`'${link.name}' 링크를 끝냈습니다.`));
    router.refresh();
  }

  async function copy(link: PromotionLink) {
    const tell = panel ? setPanelMessage : setMessage;
    try {
      await navigator.clipboard.writeText(linkAddress(link));
      tell(success(`'${link.name}' 링크를 복사했습니다.`));
    } catch {
      tell(failureText('복사하지 못했습니다. QR을 열어 링크를 직접 고르세요.'));
    }
  }

  return { panel, pending, message, panelMessage, open, create, end, copy, setPanelMessage };
}
