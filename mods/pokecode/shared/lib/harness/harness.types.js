/**
 * @typedef {object} HarnessCapabilities
 * @property {boolean} engineChat
 * @property {boolean} compose
 * @property {boolean} stop
 * @property {boolean} answer
 * @property {boolean} modeSwitch
 * @property {boolean} modelPicker
 * @property {boolean} slashCommands
 * @property {boolean} usageQuota
 * @property {boolean} usageTokens
 * @property {boolean} progressTasks
 * @property {boolean} compactCue
 * @property {boolean} sessionEnd
 * @property {boolean} toolFailureCue
 */

/**
 * @typedef {object} Harness
 * @property {string} id
 * @property {string} name
 * @property {Readonly<{ id: string, name: string, tone: string }> | null} team
 * @property {Readonly<{ id: string, species: string }> | null} mascot
 * @property {readonly string[]} run
 * @property {readonly string[]} programKeys
 * @property {readonly string[]} herdrApps
 * @property {Readonly<{ flag: string, id: RegExp }> | null} resume
 * @property {readonly string[]} askTools
 * @property {readonly string[]} planTools
 * @property {string} modelPrefix
 * @property {readonly string[]} modelFamilies
 * @property {readonly Readonly<{ folder: string, suffix: string }>[]} roleFolders
 * @property {readonly string[]} builtinTypes
 * @property {Readonly<HarnessCapabilities>} capabilities
 */

export {};
