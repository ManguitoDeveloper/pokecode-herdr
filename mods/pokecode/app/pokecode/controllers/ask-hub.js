/** @type {(...args: any[]) => any} */
const noop = () => {};

export function createAskHub() {
  return { busy: () => false, focused: () => false, pending: false, aside: false, take: noop };
}
