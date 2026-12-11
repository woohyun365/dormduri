import { Check, Minus, X, type LucideIcon } from 'lucide-react';
import { passwordRuleCopy } from '../model/formCopy';
import type { PasswordRuleState, PasswordRuleStates } from '../model/passwordRules';

// The rules under a new password in two columns (C-explore r4): a small line icon and the rule, quiet until a
// rule fails. Each rule's state is also words for a screen reader ('10~128자: 충족'), not only an icon and color;
// the list announces changes politely while the member types.
const look: Record<PasswordRuleState, { icon: LucideIcon; iconTone: string; text: string }> = {
  unchecked: { icon: Minus, iconTone: 'text-fg-muted', text: 'text-fg-muted' },
  met: { icon: Check, iconTone: 'text-fg-positive', text: 'text-fg-muted' },
  unmet: { icon: X, iconTone: 'text-fg-danger', text: 'text-fg-danger' },
};

const order = ['length', 'characters', 'noSpace', 'notEmail', 'confirmMatch'] as const;

export function PasswordRules({ states, id }: { states: PasswordRuleStates; id?: string }) {
  return (
    <ul
      id={id}
      aria-label={passwordRuleCopy.name}
      aria-live="polite"
      className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-body-sm"
    >
      {order.map((rule) => {
        const ruleState = states[rule];
        if (!ruleState) return null;
        const { icon: Icon, iconTone, text } = look[ruleState];
        return (
          <li key={rule} className={`flex items-center gap-1.5 ${text}`}>
            <Icon
              aria-hidden="true"
              strokeWidth={2.5}
              className={`size-3.5 shrink-0 ${iconTone}`}
            />
            {passwordRuleCopy[rule]}
            <span className="sr-only">: {passwordRuleCopy.state[ruleState]}</span>
          </li>
        );
      })}
    </ul>
  );
}
