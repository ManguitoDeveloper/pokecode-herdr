/** @type {(...args: any[]) => any} */
const noop = () => {};

export function createAskHub() {
  return { busy: () => false, pending: false, take: noop };
}
