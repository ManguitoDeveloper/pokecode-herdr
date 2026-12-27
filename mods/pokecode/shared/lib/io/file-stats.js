const STAT = "/usr/bin/stat";
const FORMAT = "%HT\t%z\t%i-%Fm\t%N";
const TIMEOUT_MS = 5000;
const REGULAR = "Regular File";

/**
 * @param {(command: string, args: string[], options: { timeout: number }) => Promise<{ stdout: string }>} exec
 * @param {string[]} paths
 * @param {number} limit
 * @returns {Promise<Map<string, string>>}
 */
export async function regularFiles(exec, paths, limit) {
  const found = new Map();
  if (paths.length === 0) return found;
  const { stdout } = await exec(STAT, ["-L", "-f", FORMAT, ...paths], { timeout: TIMEOUT_MS });
  for (const line of String(stdout).split("\n")) {
    const [type, size, stamp, ...name] = line.split("\t");
    if (type === REGULAR && Number(size) <= limit) found.set(name.join("\t"), `${stamp}-${size}`);
  }
  return found;
}
