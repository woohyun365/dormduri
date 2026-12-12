import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { passwordRuleCopy } from '../model/formCopy';
import { passwordRuleStates } from '../model/passwordRules';
import { PasswordRules } from './PasswordRules';

const email = 'student@kangwon.ac.kr';

function ruleItems() {
  return within(screen.getByRole('list', { name: passwordRuleCopy.name })).getAllByRole('listitem');
}

describe('PasswordRules', () => {
  it('reads each rule with its state in words', () => {
    render(
      <PasswordRules
        states={passwordRuleStates({ password: 'short', email, confirmPassword: 'other' })}
      />,
    );

    expect(ruleItems().map((item) => item.textContent)).toEqual([
      `${passwordRuleCopy.length}: ${passwordRuleCopy.state.unmet}`,
      `${passwordRuleCopy.characters}: ${passwordRuleCopy.state.met}`,
      `${passwordRuleCopy.noSpace}: ${passwordRuleCopy.state.met}`,
      `${passwordRuleCopy.notEmail}: ${passwordRuleCopy.state.met}`,
      `${passwordRuleCopy.confirmMatch}: ${passwordRuleCopy.state.unmet}`,
    ]);
  });

  it('leaves out the confirmation rule when the screen has no confirmation field', () => {
    render(<PasswordRules states={passwordRuleStates({ password: '', email })} />);

    expect(ruleItems()).toHaveLength(4);
    expect(ruleItems()[0]).toHaveTextContent(
      `${passwordRuleCopy.length}: ${passwordRuleCopy.state.unchecked}`,
    );
  });

  // Decision kept from the old PasswordRequirementList test (auth/components/__tests__ line 40): no rule asks for
  // a mix of character kinds (docs/policies/authentication.md AU-R139 필수 조합 "두지 않음").
  it('shows no character-mix rule', () => {
    render(<PasswordRules states={passwordRuleStates({ password: 'abcdefghijk', email })} />);

    expect(screen.queryByText(/영문 포함|숫자 포함|특수문자 포함/)).not.toBeInTheDocument();
  });

  it('announces rule changes politely while the member types', () => {
    render(<PasswordRules states={passwordRuleStates({ password: '', email })} />);

    expect(screen.getByRole('list', { name: passwordRuleCopy.name })).toHaveAttribute(
      'aria-live',
      'polite',
    );
  });
});
