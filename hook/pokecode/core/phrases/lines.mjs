import { bashLine } from "./bash.mjs";
import { about, pictureLine } from "./topics.mjs";
import { described, firstUsable } from "./words.mjs";

const searching = (input) => (input.pattern ? "Looking through the code" : "");

const running = (input) => firstUsable(described(input.description), bashLine(input.command));

const editing = (input) => about("Changing", input.path);
const lookingUp = () => "Looking things up online";

export const PROGRESS_LINES = {
  read: (input) => pictureLine(input.path) || about("Studying", input.path),
  edit: editing,
  write: editing,
  search: searching,
  shell: running,
  web: lookingUp,
  handback: () => null,
};
