import { ANTIGRAVITY } from "./antigravity.constants.js";
import { CLAUDE } from "./claude.constants.js";

/** @import { Harness } from "./harness.types.js" */

/** @type {Readonly<Record<string, Readonly<Harness>>>} */
export const HARNESS_BY_ID = Object.freeze({
  claude: CLAUDE,
  antigravity: ANTIGRAVITY,
});
