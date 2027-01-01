import { closeSync, constants, openSync } from "node:fs";

const O_EXLOCK = 0x20;

export function takeLock(file) {
  if (process.platform !== "darwin") return () => {};
  const flags = constants.O_RDWR | constants.O_CREAT | constants.O_NONBLOCK | O_EXLOCK;
  let handle;
  try {
    handle = openSync(file, flags, 0o600);
  } catch (error) {
    if (error.code === "EAGAIN") return null;
    throw error;
  }
  let held = true;
  return () => {
    if (held) closeSync(handle);
    held = false;
  };
}
