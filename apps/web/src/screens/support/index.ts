// Public entry of the help center screens: the home with its questions, the member's inquiries, writing one (and an appeal)
// and one inquiry, and the model their controller (src/support) maps the answers with.
export { AppealDecisionNotice } from './components/AppealDecisionNotice';
export { InquiriesScreen, InquiryUnchosen, type MoreRead } from './components/InquiriesScreen';
export {
  InquiryDetailScreen,
  type InquiryFocusTarget,
  type InquiryRead,
  type ReplySubmit,
  type WithdrawalWay,
} from './components/InquiryDetailScreen';
export {
  InquiryFormScreen,
  type FilledInquiry,
  type InquirySubmit,
} from './components/InquiryFormScreen';
export { SupportHomeScreen } from './components/SupportHomeScreen';
export type { WithdrawalCancel } from './components/WithdrawalCancelPart';
export {
  inquiryFormPath,
  isAppealWithoutRecord,
  readCategory,
  readInquiryAddress,
  type AddressQuery,
} from './model/inquiryAddress';
export { mapInquiryRefusal, toCreateRequest, type NewInquiry } from './model/inquiryForm';
export { inquirySent } from './model/inquirySent';
export { inquiryNews, toInquiryDetail, toInquiryRows } from './model/supportAnswers';
export { appealDecisionCopy, supportStatusLabels } from './model/supportCopy';
export {
  inquiryTone,
  type AppealedRead,
  type AppealedRecord,
  type InquiryAnnouncement,
  type InquiryGroup,
} from './model/supportRows';
export { formatWaitEnd } from './model/supportTime';
export { mapCancelRefusal, type WithdrawalCancelState } from './model/withdrawalCancel';
