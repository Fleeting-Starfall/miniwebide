// 轻量防抖工具：用于在高频事件（输入、内容变化）上节流，避免每键击都做重活。
export type Debounced<F extends (...args: never[]) => void> = F & {
  cancel: () => void;
  flush: () => void;
};

export function debounce<F extends (...args: never[]) => void>(
  fn: F,
  wait = 200,
): Debounced<F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: Parameters<F> | undefined;

  const wrapped = ((...args: Parameters<F>) => {
    lastArgs = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const a = lastArgs!;
      lastArgs = undefined;
      fn(...a);
    }, wait);
  }) as Debounced<F>;

  wrapped.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    lastArgs = undefined;
  };

  wrapped.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
      if (lastArgs) fn(...lastArgs);
      lastArgs = undefined;
    }
  };

  return wrapped;
}
