import { footerMode } from "../../../controllers/mode.js";
import { faceOf } from "../../face.js";
import { parseScreen, planFor, samePrompt, verifies, verifiesCursor } from "../../prompt.js";
import { dialogReason, readScreen } from "../../screen-state.js";
import {
  SETTING_REFUSALS,
  echoCount,
  outcomeOf,
  queuedOn,
  refusalOf,
  settingText,
} from "../../setting.js";
import { CLAUDE_COPY } from "../reader.constants.js";

/** @import { Reader } from "../reader.types.js" */

/** @type {Readonly<Reader>} */
export const CLAUDE_READER = Object.freeze({
  readScreen,
  parseScreen,
  planFor,
  samePrompt,
  verifies,
  verifiesCursor,
  faceOf,
  footerMode,
  setting: Object.freeze({
    text: settingText,
    refusalOf,
    echoCount,
    outcomeOf,
    queuedOn,
    refusals: SETTING_REFUSALS,
  }),
  copy: Object.freeze({ ...CLAUDE_COPY, dialog: dialogReason }),
});
