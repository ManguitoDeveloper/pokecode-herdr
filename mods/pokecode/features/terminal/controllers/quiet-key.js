export const QUIET_KEY = "f12";
export const KEY_LIMIT_MS = 1000;

/** @param {{ sendWithin: (args: string[], ms: number) => Promise<any>, now: () => number }} options */
export function createQuietKeys({ sendWithin, now }) {
  async function arrived(address, keys) {
    const at = now();
    try {
      await sendWithin(["keys", "--", address, ...keys], KEY_LIMIT_MS);
      return true;
    } catch (error) {
      if (now() - at < KEY_LIMIT_MS) throw error;
      return false;
    }
  }

  return {
    quiet: (address) => arrived(address, [QUIET_KEY]),
    press: arrived,
  };
}
