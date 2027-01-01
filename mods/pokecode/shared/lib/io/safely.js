let sink = null;
const reported = new Set();

/** @param {((part: string, error: unknown) => void) | null} next */
export function onFault(next) {
  sink = next;
  reported.clear();
}

function report(part, error) {
  if (reported.has(part)) return;
  reported.add(part);
  console.error(error);
  sink?.(part, error);
}

/**
 * @template T
 * @param {string} part
 * @param {() => T} run
 * @returns {T | undefined}
 */
export function safely(part, run) {
  try {
    const result = run();
    if (!(result instanceof Promise)) return result;
    return /** @type {T} */ (result.catch((error) => report(part, error)));
  } catch (error) {
    report(part, error);
    return undefined;
  }
}
