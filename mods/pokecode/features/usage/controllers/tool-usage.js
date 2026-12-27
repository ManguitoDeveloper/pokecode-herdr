/** @import { ToolUsage } from "../usage.types.js" */

/** @type {() => ToolUsage[]} */
let source = () => [];

/** @param {() => ToolUsage[]} next */
export function provideTools(next) {
  source = next;
}

export const toolsNow = () => source();
