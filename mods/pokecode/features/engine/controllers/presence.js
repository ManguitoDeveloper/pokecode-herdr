/** @param {(state: any) => Promise<unknown>} send */
export function createPresence(send) {
  let state = null;
  let told = null;
  const push = () => {
    if (state === null) return;
    const text = JSON.stringify(state);
    if (text === told) return;
    told = text;
    send(state).catch((error) => {
      if (error?.code !== "unknown_op") told = null;
    });
  };
  return {
    declare(next) {
      state = next;
      push();
    },
    resend() {
      told = null;
      push();
    },
  };
}
