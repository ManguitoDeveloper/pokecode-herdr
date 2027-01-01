import { EngineError } from "./engine-error.mjs";

const TEXT_BY_WHERE = Object.freeze({
  herdr: "this chat is running in a Herdr tab",
  outside: "this chat is running in another program",
  engine: "this chat is already running as another chat",
});

const refusal = (holder) =>
  new EngineError("busy", TEXT_BY_WHERE[holder.where], "elsewhere", holder);

export const sameSession = (one, other) =>
  String(one).toLowerCase() === String(other).toLowerCase();

export function createClaims({ chats, holds, occupant }) {
  const newest = (session) =>
    Object.values(chats)
      .filter((rec) => sameSession(rec.session, session))
      .sort((a, b) => b.updated - a.updated)[0]?.chat;

  async function claim(chat, session) {
    const other = Object.values(chats).find(
      (rec) => rec.chat !== chat && sameSession(rec.session, session) && holds(rec.chat)
    );
    if (other) throw refusal({ where: "engine", chat: other.chat });
    const holder = await occupant(session);
    if (holder) throw refusal(holder);
  }

  async function reopening(msg) {
    const chat = msg.chat ?? (msg.resume ? newest(msg.resume) : undefined);
    const known = chat !== undefined && Object.hasOwn(chats, chat) ? chats[chat] : null;
    const resumed = known && known.sessions.includes(known.session) ? known.session : null;
    const session = msg.resume ?? resumed;
    if (session && !(known && holds(chat))) await claim(chat, session);
    if (chat === msg.chat) return msg;
    return { ...msg, chat, cwd: holds(chat) ? known.cwd : msg.cwd };
  }

  return { claim, reopening };
}
