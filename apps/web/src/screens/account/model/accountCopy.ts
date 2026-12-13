import { deleteCopy } from './deleteCopy';
import { devicesCopy } from './devicesCopy';
import { passwordChangeCopy } from './passwordChangeCopy';

// The account menu (frame K beside the card from lg, the arrival screen's links) names each page by its title; leaving
// the service stands apart in danger words (Owner 2026-12-09).
export const accountMenuCopy = {
  name: '계정 메뉴',
  heading: '계정',
  password: passwordChangeCopy.title,
  devices: devicesCopy.title,
  delete: deleteCopy.title,
} as const;

// The account screens' way back on a narrow screen, where the menu is the page before.
export const accountFrameCopy = { back: '이전 화면으로' } as const;
