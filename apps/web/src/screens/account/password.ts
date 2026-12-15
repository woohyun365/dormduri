// Public entry of the password change (/account/password): its controller (src/auth/flows/account-password) imports
// only this file.
export {
  PasswordChangeScreen,
  type PasswordChangeEmailStep,
  type PasswordChangeFocusTarget,
  type PasswordChangeScreenProps,
  type PasswordChangeSubmitState,
} from './components/PasswordChangeScreen';
export {
  mapPasswordChangeRefusal,
  maskAccountEmail,
  type PasswordChangeFailure,
  type PasswordChangeField,
  type PasswordChangeMode,
} from './model/passwordChange';
export { passwordChangeCopy } from './model/passwordChangeCopy';
