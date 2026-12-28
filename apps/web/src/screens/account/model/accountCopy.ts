import { deleteCopy } from './deleteCopy';
import { devicesCopy } from './devicesCopy';
import { passwordChangeCopy } from './passwordChangeCopy';

// The account menu (frame K beside the card from lg, the arrival screen's links) names each page by its title; leaving
// the service stands apart in danger words (Owner 2026-12-09).
export const accountMenuCopy = {
  name: '계정 메뉴',
  heading: '계정',
  password: passwordChangeCopy.title,
  // The recovery address's page is with the settings screens (recoveryEmailCopy.title).
  recoveryEmail: '복구 이메일',
  devices: devicesCopy.title,
  delete: deleteCopy.title,
} as const;
