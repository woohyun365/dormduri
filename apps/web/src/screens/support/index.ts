// Public entry of the help center screens: the home, the FAQ, the member's inquiries, writing one (and an appeal)
// and one inquiry, and the model their controller (src/support) maps the answers with.
export { AppealDecisionNotice } from './components/AppealDecisionNotice';
export { FaqScreen } from './components/FaqScreen';
export { InquiriesScreen, type MoreRead } from './components/InquiriesScreen';
export {
  InquiryDetailScreen,
  type InquiryFocusTarget,
  type InquiryRead,
  type MailChange,
  type ReplySubmit,
  type WithdrawalWay,
} from './components/InquiryDetailScreen';
export {
  InquiryFormScreen,
  type FilledInquiry,
  type InquirySubmit,
} from './components/InquiryFormScreen';
export { SupportHomeScreen } from './components/SupportHomeScreen';
export {
  inquiryFormPath,
  isAppealWithoutRecord,
  readCategory,
  readInquiryAddress,
  type AddressQuery,
} from './model/inquiryAddress';
export { mapInquiryRefusal, toCreateRequest } from './model/inquiryForm';
export { inquiryNews, toInquiryDetail, toInquiryRows } from './model/supportAnswers';
export { appealDecisionCopy, supportStatusLabels } from './model/supportCopy';
export {
  inquiryTone,
  type AppealedRead,
  type AppealedRecord,
  type InquiryAnnouncement,
} from './model/supportRows';
export { formatWaitEnd } from './model/supportTime';
