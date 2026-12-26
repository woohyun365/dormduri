// The words of a read: calm lines while it runs, when it runs long and when it is done, all three for screen readers
// beside the page's skeleton, and a failure with one way to read again. `object` is what is read with its object
// particle ('알림을', '공지를').
export type LoadCopy = {
  readonly loading: { readonly title: string };
  readonly slow: string;
  readonly done: string;
  readonly failed: { readonly title: string; readonly detail: string; readonly retry: string };
};

export function loadCopy(object: string): LoadCopy {
  return {
    loading: { title: `${object} 불러오고 있어요.` },
    slow: `${object} 불러오는 데 시간이 걸리고 있어요.`,
    done: `${object} 불러왔어요.`,
    failed: {
      title: `${object} 불러오지 못했어요`,
      detail: '네트워크를 확인한 뒤 다시 불러와 주세요.',
      retry: '다시 불러오기',
    },
  };
}
