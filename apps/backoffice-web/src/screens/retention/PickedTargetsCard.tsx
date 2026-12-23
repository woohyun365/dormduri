import type { ReactNode } from 'react';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Notice } from '@/ui/Notice';
import { countSummary } from './disclosure-request';
import { pickedCounts, refusal, type PickedTargets } from './picked-targets';

/** The marked targets over the form of the request that names them, and why they cannot go in one request. */
export function PickedTargetsCard({
  title,
  picked,
  pending,
  onClear,
  children,
}: {
  readonly title: string;
  readonly picked: PickedTargets;
  readonly pending: boolean;
  readonly onClear: () => void;
  readonly children: ReactNode;
}) {
  const { identities, vaultObjects } = picked;
  const refused = refusal(picked);
  const summary = [
    identities.length ? `식별 정보 ${identities.length}건` : null,
    vaultObjects.length ? `보관 기록 ${vaultObjects.length}건` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Card id="retention-request" title={title}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body font-semibold text-fg-neutral tabular-nums">
            고른 대상: {summary}
          </p>
          {vaultObjects.length ? (
            <p className="text-caption text-fg-description tabular-nums">
              {countSummary(pickedCounts(vaultObjects))}
            </p>
          ) : null}
        </div>
        <Button tone="secondary" size="sm" disabled={pending} onClick={onClear}>
          모두 빼기
        </Button>
      </div>
      {refused ? (
        <Notice tone="warning" role="status">
          {refused}
        </Notice>
      ) : null}
      {children}
    </Card>
  );
}
