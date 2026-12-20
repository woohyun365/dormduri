// The words of a read in its three states, the same shape as the devices screen's (frame K): a calm line while it
// runs, a line that says the connection is slow and the read goes on, and a failure with one way to read again.
// `object` is what is read with its object particle ('알림을', '공지를').
export type LoadCopy = {
  readonly loading: { readonly title: string; readonly detail: string };
  readonly slow: { readonly title: string; readonly detail: string };
  readonly failed: { readonly title: string; readonly detail: string; readonly retry: string };
};

export function loadCopy(object: string): LoadCopy {
  return {
    loading: { title: `${object} 불러오고 있어요.`, detail: '잠시만 기다려 주세요.' },
    slow: {
      title: `${object} 불러오는 데 시간이 걸리고 있어요.`,
      detail: '연결이 느린 것 같아요. 이 화면을 그대로 두면 이어서 불러와요.',
    },
    failed: {
      title: `${object} 불러오지 못했어요`,
      detail: '네트워크를 확인한 뒤 다시 불러와 주세요.',
      retry: '다시 불러오기',
    },
  };
}
