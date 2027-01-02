// Public entry of the screens of a term's profile (see README.md).
export { TermProfileRegistration } from './components/TermProfileRegistration';
export {
  NO_ANSWERS,
  type DormitoryChoice,
  type TermProfileAnswers,
  type Topic,
} from './model/answers';
export type { ProfileMember } from './components/ProfileCard';
export type { RegisterResult } from './components/PreviewStep';
export type { FindingRoommates } from './components/RegisteredStep';
export type { TermNames } from './model/copy';
export { startRegistration, type RegistrationDraft } from './model/registration';
