import { deleteCopy } from './deleteCopy';
import { devicesCopy } from './devicesCopy';
import { passwordChangeCopy } from './passwordChangeCopy';

// The settings' menu (Owner 2026-12-28) names each page by its title; leaving the service stands apart in danger words
// (Owner 2026-12-09).
export const accountMenuCopy = {
  name: '설정 메뉴',
  account: '계정',
  password: passwordChangeCopy.title,
  // The recovery address's page and the service's information are with the settings screens (recoveryEmailCopy.title).
  recoveryEmail: '복구 이메일',
  devices: devicesCopy.title,
  about: '약관·정보',
  delete: deleteCopy.title,
} as const;
