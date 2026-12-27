export function createSignal() {
  /** @type {(...args: any[]) => any} */
  let wake = () => {};
  let promise = new Promise((resolve) => {
    wake = resolve;
  });
  return {
    wait: () => promise,
    fire() {
      wake();
      promise = new Promise((resolve) => {
        wake = resolve;
      });
    },
  };
}
