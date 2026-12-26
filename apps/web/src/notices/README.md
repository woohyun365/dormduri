# notices

공지 화면과 띠·창의 controller입니다. 화면은 [`screens/notices`](../screens/notices/README.md), 표시 자리·닫기 기억·반영 시각의 규칙은
[알림함 정책](../../../../docs/policies/notification-inbox.md) `NI-R7`~`NI-R9`, API는
[사용자 API notices](../../../api/src/engagement/notices/README.md)가 소유합니다. 개인 알림함과 문의는 다루지 않습니다.

| 파일                                                 | 책임                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------- |
| `NoticesPageClient.tsx`·`NoticeDetailPageClient.tsx` | 목록과 상세. 로그인을 확인해 다른 화면으로 보내지 않음                |
| `ServiceNotices.tsx`                                 | layout(`/notices`·`/support`·`/me`·`/settings`·`/notifications`)의 띠 |
| `useArrivalNotices.tsx`                              | 도착 화면의 띠와 창                                                   |
| `shown/shownNotices.ts`                              | 무엇을 띠와 창에 보일지 정하는 규칙 전부. React를 쓰지 않음           |
| `shown/deviceMemory.ts`                              | 기기 기억 둘: 창의 하루 기억, 비회원이 닫은 띠                        |
| `shown/noticeRecord.ts`                              | 로그아웃이 닫기 기록 호출을 끊는 길                                   |
| `api/noticesApi.ts`                                  | BFF 호출과 계약 확인                                                  |

## 띠와 창의 규칙

- 읽는 때: 화면을 열 때와 주소(pathname)가 바뀔 때마다 띠 묶음을 다시 읽습니다. polling은 없고 브라우저에 유효 시간을 두지 않습니다(사용자
  API의 30초에 더해지지 않게). 다시 읽는 동안과 못 읽었을 때는 앞 묶음을 둡니다. 앞 묶음은 공개 값이라 module에 남아 다음 layout이
  이어 씁니다. 회원이 닫은 공지는 빼고 남깁니다. 내린 지 오래된 공지는 서버 기록에 없어 다음 layout이 닫은 것을 알 수 없기 때문입니다.
- 닫은 공지: 회원은 서버 기록, 그 밖은 기기 기억만 봅니다. 서버 기록은 묶음에 아직 대조하지 않은 공지가 있을 때만 읽습니다. 기록이
  401이면(session 확인 뒤에도) 그때부터 비회원으로 보고 회원의 기록을 버립니다. 회원의 기억은 component와 함께 사라지므로 로그인을
  거치면 새 회원의 기록을 읽습니다. 로그인 전에 그린 화면이 뒤로 가기로 되살아나도, 이 문서에서 회원 기록을 읽은 적이 있으면 회원으로
  봅니다.
- 기록을 기다리는 동안 회원에게는 대조하지 않은 공지를 보이지 않습니다. 2초가 지나거나 못 읽으면 띠만 보이고, 창은 기록이 답할 때까지
  열지 않습니다. 앞 화면의 묶음만으로도 창을 열지 않습니다.
- 닫기: 답과 상관없이 그 방문에서는 숨깁니다. 실패를 알리는 문구는 없습니다. 같은 공지가 목록에 있기 때문입니다.
- 창: '닫기'는 그 창의 공지 모두, '공지 보기'는 그 공지 하나를 오늘(한국 날짜) 다시 열지 않게 기기에 적습니다. '다시 보지 않기'는 띠
  닫기와 같은 회원 기록이고, 그것으로 창이 끝나면 앞에서 넘긴 공지는 '닫기'와 같이 적습니다. Esc·뒤로 가기는 적지 않습니다. 열린
  창은 회원이 닫을 때까지 둡니다.
- 게시 끝: 서버 시각으로 셉니다. 묶음 답의 `Date`와 기기 시각의 차이를 함께 두고, 가장 이른 끝이 지나면 다시 읽습니다. 답에 끝난 공지가
  남아 있으면 2초 뒤 두 번까지 다시 읽고 그래도 있으면 뺍니다. 못 읽으면 끝난 공지를 스스로 뺍니다.
- 끊기: 닫기 기록 호출은 401 뒤 session 확인으로 로그인 cookie를 바꿀 수 있습니다. 그래서 화면이 사라질 때와 로그아웃을 시작할 때
  끊고(`stopRecord`), 로그아웃이 실패하면 잇습니다(`allowRecord`). 도착 화면은 자기 session 확인이 끝난 뒤에 기록을 읽습니다.
- 기기 기억은 모양이 다르면 없는 것으로 봅니다. 비회원 목록에서 끝난 공지를 지우는 정리는 묶음이 상한(스물)보다 적을 때만 합니다.
- 점검용 합성 계정은 닫기 쓰기가 거부되고 기록은 비어 있어, 창의 하루 기억만 남습니다.

## 검사

- 규칙: `shown/*.dom.test.ts`(고르기, 창 기억, 읽는 중과 실패, 계정이 바뀜, 끊기, 게시 끝과 기기 시계).
- 연결: `ServiceNotices.test.tsx`, `useArrivalNotices.test.tsx`, `noticesPages.test.tsx`, `api/noticesApi.test.ts`, 도착 화면
  `src/auth/flows/account-arrival/AccountArrivalNotices.test.tsx`, 설정 화면 로그아웃 `src/settings/SettingsPageClient.test.tsx`.
