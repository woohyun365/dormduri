import { Check, X, type LucideIcon } from 'lucide-react';
import { passwordRuleCopy } from '../model/formCopy';
import type { PasswordRuleState, PasswordRuleStates } from '../model/passwordRules';

// The rules under a new password in two columns, quiet until there is something to check. A rule that is met or not takes
// its color and a small mark after its words, so the words never move. Each rule's state is also words for a screen reader
// ('10~128자: 충족'), not only an icon and color; the list announces changes politely while the member types.
const look: Record<PasswordRuleState, { icon: LucideIcon | null; text: string }> = {
  unchecked: { icon: null, text: 'text-fg-quiet' },
  met: { icon: Check, text: 'font-semibold text-fg-positive' },
  unmet: { icon: X, text: 'text-fg-danger' },
};

const order = ['length', 'characters', 'noSpace', 'notEmail', 'confirmMatch'] as const;

export function PasswordRules({ states, id }: { states: PasswordRuleStates; id?: string }) {
  return (
    <div className="@container">
      <ul
        id={id}
        aria-label={passwordRuleCopy.name}
        aria-live="polite"
        className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-body-sm cramped:grid-cols-1"
      >
        {order.map((rule) => {
          const ruleState = states[rule];
          if (!ruleState) return null;
          const { icon: Icon, text } = look[ruleState];
          return (
            <li key={rule} className={`flex items-center gap-1.5 ${text}`}>
              {passwordRuleCopy[rule]}
              <span className="sr-only">: {passwordRuleCopy.state[ruleState]}</span>
              {Icon ? (
                <Icon aria-hidden="true" strokeWidth={2.5} className="size-3.5 shrink-0" />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
