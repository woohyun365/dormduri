// The account's address for a password manager, which files a new password under the name field before it: a screen that
// asks only for the password has none (measured in Chrome, 2026-12-29). It is out of sight, of the Tab order and of a
// screen reader, as the member has given it already.
export function AccountNameField({ email }: { email: string }) {
  return (
    <input
      type="text"
      name="username"
      autoComplete="username"
      value={email}
      readOnly
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  );
}
