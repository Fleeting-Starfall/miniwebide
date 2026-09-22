import { reactive } from "vue";

// State machine for the in-app "choose workspace directory" dialog.
// httpDrive.open() calls askRootPath() when the backend has no root set;
// the always-mounted <RootPicker> in Workbench renders the input and resolves the user's entry.
interface RootPickerState {
  open: boolean;
  error: string;
  pending: ((value: string | null) => void) | null;
}

export const rootPicker = reactive<RootPickerState>({
  open: false,
  error: "",
  pending: null,
});

// Show a picker; returns the user-entered absolute path, or null if cancelled.
export function askRootPath(): Promise<string | null> {
  rootPicker.error = "";
  return new Promise((resolve) => {
    rootPicker.pending = resolve;
    rootPicker.open = true;
  });
}

// Called by the dialog UI: submit the user input or cancel.
export function resolveRootPath(value: string | null): void {
  const r = rootPicker.pending;
  rootPicker.pending = null;
  rootPicker.open = false;
  r?.(value);
}
