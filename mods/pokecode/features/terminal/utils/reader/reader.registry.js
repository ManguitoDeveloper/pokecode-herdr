import { DEFAULT_ID } from "../../../../shared/lib/harness/harness.js";
import { ANTIGRAVITY_READER } from "./utils/antigravity/antigravity.js";
import { CLAUDE_READER } from "./utils/claude.js";

/** @import { Reader } from "./reader.types.js" */

/** @type {Readonly<Record<string, Readonly<Reader>>>} */
export const READER_BY_ID = Object.freeze({
  claude: CLAUDE_READER,
  antigravity: ANTIGRAVITY_READER,
});

/** @param {string | null} [id] */
export function readerOf(id = DEFAULT_ID) {
  return Object.hasOwn(READER_BY_ID, id) ? READER_BY_ID[id] : READER_BY_ID[DEFAULT_ID];
}
