'use client';

import { useEffect, useRef } from 'react';
import type { PromotionLinkListResponse } from '@repo/product-metrics-contract';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { ShareBar } from '@/ui/chart/ShareBar';
import { EmptyState } from '@/ui/EmptyState';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { failureText } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TableRegion, TD, TH } from '@/ui/table';
import { LinkDrawer } from './LinkDrawer';
import { CountLine, NUMBER_CELL } from './MetricParts';
import { CHANNEL_NAMES, count, signupRate } from './metric-text';
import { leftOutText } from './metric-tiles';
import { NewLinkDrawer } from './NewLinkDrawer';
import { tagsText } from './promotion-link-address';
import { usePromotionLinks } from './usePromotionLinks';

type Link = PromotionLinkListResponse['links'][number]['link'];

/** 홍보 링크: links whose visits and signups are counted apart. The counts are of the ended days that were counted. */
export function LinksScreen({
  list,
  canWrite,
}: {
  readonly list: PromotionLinkListResponse;
  readonly canWrite: boolean;
}) {
  const { panel, pending, message, panelMessage, open, create, end, copy, setPanelMessage } =
    usePromotionLinks();
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);
  const most = Math.max(0, ...list.links.map(({ visited }) => visited));

  const actions = (link: Link) => (
    <div className="flex gap-2">
      <Button
        tone="secondary"
        size="sm"
        aria-label={`${link.name} 링크 복사`}
        onClick={() => void copy(link)}
      >
        복사
      </Button>
      <Button
        tone="secondary"
        size="sm"
        aria-label={`${link.name} QR`}
        onClick={() => open({ kind: 'shown', link })}
      >
        QR
      </Button>
    </div>
  );

  return (
    <>
      <PageHeader
        title="홍보 링크"
        meta={
          list.daysNotCounted > 0
            ? `어제까지 센 수입니다. ${leftOutText(list.daysNotCounted)}`
            : '어제까지 센 수입니다.'
        }
        actions={
          canWrite ? <Button onClick={() => open({ kind: 'new' })}>링크 만들기</Button> : null
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      {list.links.length ? (
        <Card id="links" title="만든 링크" flush>
          <ul className="divide-y divide-stroke-row border-t border-stroke-subtle md:hidden">
            {list.links.map((row) => (
              <li key={row.link.id} className="flex flex-col gap-2 px-card py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-body font-semibold text-fg-neutral wrap-anywhere">
                    {row.link.name}
                  </p>
                  <LinkState link={row.link} />
                </div>
                <p className="text-caption text-fg-muted">{tagsText(row.link.tags)}</p>
                <CountLine name="방문" value={count(row.visited, '번')}>
                  <ShareBar value={row.visited} most={most} />
                </CountLine>
                <p className="flex flex-wrap gap-x-3 text-label text-fg-description tabular-nums">
                  <span>{CHANNEL_NAMES[row.link.channel]}</span>
                  <span>가입 {count(row.signedUp, '명')}</span>
                  <span>가입 비율 {signupRate(row)}</span>
                </p>
                {actions(row.link)}
              </li>
            ))}
          </ul>
          <div className="max-md:hidden">
            <TableRegion label="홍보 링크">
              <table className="w-full border-t border-stroke-subtle">
                <thead>
                  <tr>
                    {['이름', '상태', '경로'].map((label) => (
                      <th key={label} scope="col" className={TH}>
                        {label}
                      </th>
                    ))}
                    <th scope="col" colSpan={2} className={`${TH} w-1/4`}>
                      방문
                    </th>
                    {['가입', '가입 비율'].map((label) => (
                      <th key={label} scope="col" className={`${TH} text-right`}>
                        {label}
                      </th>
                    ))}
                    <th scope="col" className={TH}>
                      링크
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stroke-row">
                  {list.links.map((row) => {
                    const { link, visited, signedUp } = row;
                    return (
                      <tr key={link.id}>
                        <th scope="row" className={`${TD} min-w-44 text-left font-normal`}>
                          <span className="block font-semibold wrap-anywhere">{link.name}</span>
                          <span className="block text-caption text-fg-muted">
                            {tagsText(link.tags)}
                          </span>
                        </th>
                        <td className={TD}>
                          <LinkState link={link} />
                        </td>
                        <td className={`${TD} whitespace-nowrap`}>{CHANNEL_NAMES[link.channel]}</td>
                        <td className={`${TD} w-1/6 min-w-24`}>
                          <ShareBar value={visited} most={most} />
                        </td>
                        <td className={NUMBER_CELL}>{count(visited, '번')}</td>
                        <td className={NUMBER_CELL}>{count(signedUp, '명')}</td>
                        <td className={NUMBER_CELL}>{signupRate(row)}</td>
                        <td className={TD}>{actions(link)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableRegion>
          </div>
        </Card>
      ) : (
        <EmptyState icon="flag" title="만든 홍보 링크가 없습니다." />
      )}
      {panel?.kind === 'new' ? (
        <NewLinkDrawer
          pending={pending}
          message={panelMessage}
          onCreate={(request) => void create(request)}
          onClose={() => open(null)}
        />
      ) : null}
      {panel?.kind === 'shown' ? (
        <LinkDrawer
          link={panel.link}
          canEnd={canWrite}
          message={panelMessage}
          onCopy={() => void copy(panel.link)}
          onSaveFailed={() => setPanelMessage(failureText('그림을 만들지 못했습니다.'))}
          onEnd={() => open({ kind: 'ending', link: panel.link })}
          onClose={() => open(null)}
        />
      ) : null}
      {panel?.kind === 'ending' ? (
        <Overlay
          id="end-link"
          variant="confirm"
          title={`'${panel.link.name}' 링크를 끝낼까요?`}
          description="끝낸 링크도 계속 열리고, 들어온 방문도 셉니다. 다시 쓰는 중으로 바꿀 수는 없습니다."
          busy={pending}
          onClose={() => open(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void end(panel.link)}>
              {pending ? '끝내는 중' : '링크 끝내기'}
            </Button>
          }
        >
          {panelMessage ? (
            <Notice tone={panelMessage.tone} role={panelMessage.role}>
              {panelMessage.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
    </>
  );
}

function LinkState({ link }: { readonly link: Link }) {
  return (
    <StatusBadge meaning={link.endedAt === null ? 'success' : 'pending'}>
      {link.endedAt === null ? '쓰는 중' : '끝냄'}
    </StatusBadge>
  );
}
