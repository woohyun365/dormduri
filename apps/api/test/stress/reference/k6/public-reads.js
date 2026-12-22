// 인증 밖 읽기. hash가 도는 동안과 쉬는 동안을 같은 요청으로 견준다(D-LT6 6번).
import { sleep } from 'k6';

import { get } from './client.js';

export const PUBLIC_PAGES = ['/', '/privacy', '/terms'];

export function readsWhileBusy() {
  get('/privacy', 'public-page');
  get('/api/legal/documents/active-bundle', 'public-api');
  // 한 주소가 같은 경로를 60초에 60번 넘게 부르지 않게 한다.
  sleep(2);
}
