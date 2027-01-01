const LOOKUP_MS = Object.freeze([500, 1000, 2000, 4000, 10_000]);
const UNANSWERED_MS = 10_000;

export function createChatLookup({ request, timer, onFound, onSilent }) {
  let tab = null;
  let up = false;
  let round = 0;
  let retry = null;
  let patience = null;
  let silent = false;

  function cancel() {
    round += 1;
    retry?.cancel();
    patience?.cancel();
    silent = false;
  }

  async function ask(mine, step) {
    try {
      const { chats } = await request("list");
      if (mine !== round) return;
      patience.cancel();
      if (silent) {
        silent = false;
        onSilent();
      }
      const found = chats.find((chat) => chat.tab === tab);
      if (found) onFound(found);
    } catch {
      if (mine !== round) return;
    }
    if (mine !== round) return;
    const delay = LOOKUP_MS[Math.min(step, LOOKUP_MS.length - 1)];
    retry = timer(delay, () => ask(mine, step + 1));
  }

  return {
    seek(wanted, connected) {
      const reconnected = connected && !up;
      up = connected;
      if (wanted === tab && !reconnected) return;
      cancel();
      tab = wanted;
      patience = timer(UNANSWERED_MS, () => {
        silent = true;
        onSilent();
      });
      ask(round, 0);
    },
    stop() {
      cancel();
      tab = null;
      up = false;
    },
    silent: () => silent,
  };
}
