import { reactive } from "vue";

// 应用内「选择工作目录」弹框的状态机。
// httpDrive.open() 在后端尚未设置 root 时调用 askRootPath()，
// 由常驻在 Workbench 里的 <RootPicker> 渲染输入框并 resolve 用户输入。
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

// 弹出一个选择框，返回用户输入的绝对路径；用户取消则返回 null。
export function askRootPath(): Promise<string | null> {
  rootPicker.error = "";
  return new Promise((resolve) => {
    rootPicker.pending = resolve;
    rootPicker.open = true;
  });
}

// 由弹框 UI 调用：提交用户输入或取消。
export function resolveRootPath(value: string | null): void {
  const r = rootPicker.pending;
  rootPicker.pending = null;
  rootPicker.open = false;
  r?.(value);
}
