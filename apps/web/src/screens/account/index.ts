// Public entry of the arrival screen (/account) and what every account page shares: the arrival route and its
// controller (src/auth/flows/account-arrival) import this file, each account page's controller its own entry
// (./password, ./devices, ./delete). e2e imports the model file whose words it checks, as for the legal screens.
export { AccountFrame } from './components/AccountFrame';
export { AccountMenu } from './components/AccountMenu';
export { ArrivalScreen, type LogoutState } from './components/ArrivalScreen';
export { arrivalCopy } from './model/arrivalCopy';
export { accountMenuCopy } from './model/accountCopy';
export {
  isReconsentRefusal,
  isRestrictedRefusal,
  isSignedOutRefusal,
  type AccountRefusal,
} from './model/accountRefusal';
