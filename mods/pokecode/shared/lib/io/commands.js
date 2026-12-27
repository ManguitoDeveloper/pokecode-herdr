import { exec as hostExec, hc as hostHc, watchFolder as hostWatchFolder } from "herdr";
import { noteExec, noteWatch } from "./stats.js";

/** @type {typeof hostExec} */
export const exec = (...args) => {
  noteExec();
  return hostExec(...args);
};

/** @type {typeof hostHc} */
export const hc = (...args) => {
  noteExec();
  return hostHc(...args);
};

/** @type {typeof hostWatchFolder} */
export const watchFolder = (...args) => {
  noteWatch();
  return hostWatchFolder(...args);
};
