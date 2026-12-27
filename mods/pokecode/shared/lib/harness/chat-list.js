export const NO_LINK = "The chat engine is not connected";
const RESTART = "Restart the chat engine to see this list";

const FAILURE_BY_REASON = Object.freeze({
  not_found: "Antigravity was not found on this computer",
  timeout: "Antigravity took too long. Try again",
  too_large: "Antigravity's chat list is too long to read",
  failed: "Sign in in the Antigravity terminal, then retry",
  unreadable: "PokeCode cannot read Antigravity's chat list",
});

export function chatsRefusal(link, harness) {
  if (!link.state.hello) return NO_LINK;
  return link.state.hello.chatHarnesses?.includes(harness) === true ? null : RESTART;
}

export function chatsFailure(error, link) {
  if (error?.code === "link_down" || !link.state.hello) return NO_LINK;
  return FAILURE_BY_REASON[error?.reason] ?? "Antigravity did not list its chats";
}
