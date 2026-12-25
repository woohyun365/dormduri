import type { SupportAppealOutcome } from '@repo/shared/support';
import { Callout } from '@/screens/ui/form';
import { appealDecisionCopy as copy } from '../model/supportCopy';

// What the operators decided on an appeal against a measure (docs/policies/incident-enforcement.md IE-R9). In the
// appeal's own thread the answer stands under it, so only the other pages say where to read it.
export function AppealDecisionNotice({
  outcome,
  inThread = false,
}: {
  outcome: SupportAppealOutcome;
  inThread?: boolean;
}) {
  const lines = [inThread ? null : copy.answer, copy.after[outcome]].filter(
    (line) => line !== null,
  );
  return (
    <Callout
      tone="info"
      title={copy.title[outcome]}
      detail={lines.length > 0 ? lines.map((line) => <p key={line}>{line}</p>) : undefined}
    />
  );
}
