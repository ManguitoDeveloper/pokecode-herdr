/** @import { Chat } from "../chat.js" */
const AIM_PX = 6;

/** @param {Chat} chat */
export function unaim(chat) {
  chat.askAim = null;
}

/** @param {Chat} chat */
function aimOf(chat) {
  const { turn } = chat.askUi;
  if (chat.askAim?.turn !== turn)
    chat.askAim = { turn, from: null, outside: new Set(), aimed: new Set() };
  return chat.askAim;
}

const within = (at, size) => at >= 0 && at < size;

/** @param {Chat} chat */
function sight(chat, key, { position, local_position: local, bounds }) {
  const aim = aimOf(chat);
  aim.from ??= position;
  if (!within(local.x, bounds.width) || !within(local.y, bounds.height)) {
    aim.outside.add(key);
    aim.aimed.delete(key);
    return;
  }
  const far = Math.hypot(position.x - aim.from.x, position.y - aim.from.y);
  if (far >= AIM_PX || (far > 0 && aim.outside.has(key))) aim.aimed.add(key);
}

/** @param {Chat} chat */
export function aimOn(chat) {
  const { turn } = chat.askUi;
  return {
    sight: (key, event) => {
      if (chat.askUi.turn === turn) sight(chat, key, event);
    },
    aimed: (key) => aimOf(chat).aimed.has(key),
    press: (key) => {
      const aim = aimOf(chat);
      chat.askPress = { key, aim, aimed: aim.aimed.has(key) };
    },
    unaimed: (key) => {
      const press = chat.askPress;
      chat.askPress = null;
      return press?.key === key && !(press.aimed && press.aim === chat.askAim);
    },
  };
}
