// Spec helpers for feature domain mocks of the account delegate: feature domains import account code only through
// members, so this re-exports the accounts row mock (the account row with its profile basics, credential and kind).
export {
  accountDelegateMock,
  accountRowMethodMock,
  accountRowsFrom,
  toAccountRow,
} from '../../accounts/test-support/account-row.mock.js';
