import { appendFileSync, chmodSync, closeSync, openSync } from "node:fs";

const PRIVATE_MODE = 0o600;

export function createTap(file) {
  closeSync(openSync(file, "a", PRIVATE_MODE));
  chmodSync(file, PRIVATE_MODE);
  return (entry) => {
    if (entry.msg.type !== "stream_event") appendFileSync(file, `${JSON.stringify(entry)}\n`);
  };
}
