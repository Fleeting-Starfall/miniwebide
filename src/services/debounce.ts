// Lightweight debounce utility: throttles high-frequency events (input, content
// changes) so every keystroke does not do heavy work.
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
