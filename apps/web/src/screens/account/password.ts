// Public entry of the password change (/account/password): its controller (src/auth/flows/account-password) imports
// only this file.
export {
  PasswordChangeScreen,
  type PasswordChangeFocusTarget,
  type PasswordChangeScreenProps,
  type PasswordChangeSubmitState,
  type PasswordForgotState,
} from './components/PasswordChangeScreen';
export {
  mapPasswordChangeRefusal,
  type PasswordChangeFailure,
  type PasswordChangeField,
} from './model/passwordChange';
export { passwordChangeCopy } from './model/passwordChangeCopy';
