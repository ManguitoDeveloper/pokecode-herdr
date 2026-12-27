/** @import { STATES, readScreen } from "../screen-state.js" */
/** @import { parseScreen, planFor, samePrompt, verifies, verifiesCursor } from "../prompt.js" */
/** @import { faceOf } from "../face.js" */
/** @import { footerMode } from "../../controllers/mode.js" */
/** @import { echoCount, outcomeOf, queuedOn, refusalOf, settingText, SETTING_REFUSALS } from "../setting.js" */

/**
 * @typedef {object} ReaderSetting
 * @property {typeof settingText} text
 * @property {typeof refusalOf} refusalOf
 * @property {typeof echoCount} echoCount
 * @property {typeof outcomeOf} outcomeOf
 * @property {typeof queuedOn} queuedOn
 * @property {typeof SETTING_REFUSALS} refusals
 */

/**
 * @typedef {object} ReaderCopy
 * @property {string} starting
 * @property {string} asking
 * @property {string} noInputBox
 * @property {string} held
 * @property {string} [shellMode]
 * @property {(dialog: { title: string }) => string} dialog
 */

/**
 * @typedef {Omit<ReturnType<typeof readScreen>, "state"> &
 *   { state: (typeof STATES)[keyof typeof STATES] }} ReaderScreen
 */

/**
 * @typedef {object} Picker
 * @property {string} kind
 * @property {string[]} names
 * @property {string | null} cursor
 * @property {string | null} current
 * @property {string | null} effort
 * @property {string[]} levels
 */

/**
 * @typedef {object} Reader
 * @property {(text: string) => Readonly<ReaderScreen>} readScreen
 * @property {typeof parseScreen} parseScreen
 * @property {typeof planFor} planFor
 * @property {typeof samePrompt} samePrompt
 * @property {typeof verifies} verifies
 * @property {typeof verifiesCursor} verifiesCursor
 * @property {typeof faceOf} faceOf
 * @property {typeof footerMode} footerMode
 * @property {Readonly<ReaderSetting> | null} setting
 * @property {Readonly<ReaderCopy>} copy
 * @property {(screen: string) => boolean} [boxEmptied]
 * @property {(screen: string, text: string) => boolean} [stillHolds]
 * @property {(screen: string, text: string) => boolean} [showsQueued]
 * @property {(screen: string, text: string) => { prompts: number, echoes: number }} [sentRows]
 * @property {(screen: string) => boolean} [stopped]
 * @property {(screen: string) => string} [history]
 * @property {(screen: string) => boolean} [fresh]
 * @property {(screen: string) => Picker | null} [pickerOf]
 * @property {ReadonlyArray<Readonly<{ name: string, argumentHint: string }>>} [commands]
 * @property {ReadonlyArray<Readonly<{ value: string, label: string }>>} [modes]
 */

export {};
