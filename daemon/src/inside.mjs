import { realpath } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

export async function insideOf(real, root) {
  const base = await realpath(root).catch(() => null);
  if (base === null) return null;
  const inside = relative(base, real);
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    return null;
  return inside;
}
