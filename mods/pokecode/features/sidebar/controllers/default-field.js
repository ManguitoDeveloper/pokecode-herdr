import { InputState } from "gpui-base";
import { trackText } from "../../../shared/ui/text-focus.js";
import { COPY, expandPath, isFolder } from "../utils/default-space.js";

const FOCUS_DELAY_MS = 50;

export function createFolderField({ cx, exec, home, onChoose, shown }) {
  const input = InputState.new({ placeholder: COPY.placeholder });
  let error = null;

  function clear() {
    if (error === null) return;
    error = null;
    cx.notify();
  }

  async function submit() {
    const path = expandPath(input.value(), home());
    if (path === null || !(await isFolder(exec, path))) {
      error = COPY.notFolder;
      cx.notify();
      return;
    }
    onChoose(path);
  }

  function open() {
    error = null;
    input.set_value("");
    cx.timer.after(FOCUS_DELAY_MS, () => input.focus());
  }

  trackText(input, { shown });
  input.on("submit", () => submit());
  input.on("change", () => clear());

  return { input, open, submit, state: () => ({ input, error, hint: COPY.hint }) };
}
