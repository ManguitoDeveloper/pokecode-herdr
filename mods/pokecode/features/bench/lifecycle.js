const finished = new WeakSet();

function finish(view, cx) {
  if (finished.has(view)) return null;
  finished.add(view);
  if (typeof view.dispose === "function") return view.dispose();
  return view.close?.(cx);
}

export function followLifecycle(view, props, cx = null) {
  if (props?.closing === true) {
    finish(view, cx);
    return;
  }
  if (typeof props?.visible === "boolean") view.setVisible?.(props.visible, cx);
}

export function registerClose(host, key, view, cx = null) {
  if (key === undefined) return;
  host?.onClose?.(key, () => finish(view, cx));
}

export function windowActive() {
  return globalThis.window?.is_window_active?.() ?? true;
}
