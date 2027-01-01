export function createChatPages({ request, state, wake }) {
  let running = false;

  function settle(partial) {
    if (state.chatsPartial === partial) return;
    state.chatsPartial = partial;
    wake(["status"]);
  }

  async function follow(from) {
    if (running) return;
    running = true;
    try {
      for (let next = from; next;) {
        const reply = await request("list", { from: next });
        next = reply.moreChats === true ? reply.next : null;
      }
      settle(false);
    } catch {
      settle(true);
    } finally {
      running = false;
    }
  }

  return { follow };
}
