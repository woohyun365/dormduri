import { EMAIL_CODE_LENGTH } from '../../ui/model/emailCode';

// The words of the code screen signup, password reset and the email finding share. As every word of the code step
// (emailCodeCopy), none says that a mail was sent (AU-R39, AU-R64, AU-R160): the screen shows the address a code was asked
// for.
export const codeStepCopy = {
  title: [`인증 코드 ${EMAIL_CODE_LENGTH}자리를`, '적어 주세요'],
  // Read before the address under the title.
  requestedAddress: '요청한 주소',
  left: (time: string) => `${time} 남음`,
  resend: '다시 보내기',
  verify: '확인',
} as const;
