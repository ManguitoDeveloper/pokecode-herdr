const PRINTED_MS = 30_000;

const signatureOf = (pane) =>
  JSON.stringify([
    pane.scroll.total,
    pane.scroll.offset,
    pane.title,
    pane.cwd,
    pane.branch,
    pane.status,
  ]);

export function createActivity({ now = Date.now } = {}) {
  const seen = new Map();

  return {
    busy(address, pane) {
      if (pane?.status === "working") seen.delete(address);
      if (!pane?.scroll || pane.status === "working") return true;
      const signature = signatureOf(pane);
      const last = seen.get(address);
      if (last?.signature === signature) return now() - last.at < PRINTED_MS;
      seen.set(address, { signature, at: now() });
      return true;
    },
  };
}
