export const START_LIMIT_MS = 60 * 1000;

const ignore = () => {};

export function answered(promise, signal, limitMs) {
  let timer = null;
  let stop = null;
  const cut = new Promise((_, reject) => {
    stop = () => reject(new Error("the start was stopped"));
    timer = setTimeout(
      () => reject(new Error(`no answer to the start within ${limitMs / 1000} s`)),
      limitMs
    );
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
  });
  return Promise.race([promise, cut]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  });
}

export const settled = (promise) => Promise.resolve(promise).then(ignore, ignore);

export function endStart(c) {
  if (!c.waking) return Promise.resolve();
  c.starting.abort();
  return settled(c.waking).then(() => c.closing);
}
