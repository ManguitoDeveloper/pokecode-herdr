let layout = "terminals";

/** @param {unknown} name */
export function setTerminalLayout(name) {
  if (typeof name === "string" && name !== "") layout = name;
}

export const terminalLayout = () => layout;

export const openLayoutLabel = () => `Open in ${layout}`;
