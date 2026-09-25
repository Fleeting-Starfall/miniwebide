import { reactive } from "vue";

/**
 * Promise-based confirmation dialog singleton.
 *
 * Multiple callers can request confirmations concurrently; requests are
 * queued and shown one at a time so no dialog is ever lost.
 */

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

export const confirmState = reactive<{ open: boolean; opts: ConfirmOptions }>({
  open: false,
  opts: { title: "", message: "" },
});

const queue: Pending[] = [];
let current: Pending | null = null;

function showNext(): void {
  current = queue.shift() ?? null;
  if (current) {
    confirmState.open = true;
    confirmState.opts = current;
  } else {
    confirmState.open = false;
  }
}

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    queue.push({ ...opts, resolve });
    if (!current) showNext();
  });
}

/** Called by ConfirmDialog when the user picks a button. */
export function resolveConfirm(ok: boolean): void {
  if (!current) return;
  const pending = current;
  current = null;
  pending.resolve(ok);
  showNext();
}
