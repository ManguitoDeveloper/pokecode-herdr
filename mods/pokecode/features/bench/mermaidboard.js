import { mermaidKey } from "./mermaid.js";
import { flowOf, lookahead } from "./mermaidreach.js";

function freshEntry(key, source) {
  return { key, source, status: "drawing", stale: false, sourceOpen: false };
}

function carryOver(old, previous, key, source) {
  if (previous?.key === key) return { ...previous };
  const known = [...old.values()].find((entry) => entry.key === key && entry.status === "ready");
  if (known === undefined) return freshEntry(key, source);
  return { ...known, sourceOpen: false };
}

export class DiagramBoard {
  constructor(renderer) {
    this.renderer = renderer;
    this.entries = new Map();
    this.seen = new Set();
    this.flow = [];
    this.inflight = new Set();
    this.theme = null;
    this.epoch = 0;
  }

  sync(segments, theme) {
    const next = new Map();
    for (const segment of segments.filter((one) => one.kind === "mermaid")) {
      const key = mermaidKey(segment.text, theme);
      const previous = this.entries.get(segment.line);
      next.set(segment.line, carryOver(this.entries, previous, key, segment.text));
    }
    this.entries = next;
    this.flow = flowOf(segments);
    this.seen = new Set([...this.seen].filter((line) => next.has(line)));
  }

  see(line) {
    if (line === undefined || this.seen.has(line)) return false;
    this.seen.add(line);
    return true;
  }

  reach(room) {
    return new Set([...this.seen, ...lookahead(this.flow, this.seen, room)]);
  }

  wanted(theme, room) {
    const reach = this.reach(room);
    const items = new Map();
    for (const [line, entry] of this.entries) {
      const key = mermaidKey(entry.source, theme);
      if (key !== entry.key) Object.assign(entry, { key, stale: true });
      const needed = entry.status === "drawing" || entry.stale;
      if (needed && reach.has(line) && !this.inflight.has(key))
        items.set(key, { key, source: entry.source });
    }
    return [...items.values()];
  }

  apply(results) {
    for (const [key, result] of results) {
      for (const entry of this.entries.values()) {
        if (entry.key === key) Object.assign(entry, result, { stale: false });
      }
    }
  }

  async draw({ theme, room, onChange }) {
    if (theme !== this.theme) {
      this.theme = theme;
      this.epoch += 1;
      this.inflight = new Set();
    }
    const items = this.wanted(theme, room);
    if (items.length === 0) return;
    const { epoch, inflight } = this;
    for (const item of items) inflight.add(item.key);
    const onResults = (results) => {
      if (epoch !== this.epoch) return;
      this.apply(results);
      onChange();
    };
    try {
      await this.renderer.draw({ items, theme, live: () => epoch === this.epoch, onResults });
    } finally {
      for (const item of items) inflight.delete(item.key);
    }
  }

  cancel() {
    this.epoch += 1;
  }

  perform(action, host) {
    const entry = this.entries.get(action.line);
    if (entry === undefined) return;
    if (action.type === "diagramSource") entry.sourceOpen = !entry.sourceOpen;
    if (action.type === "diagramOpen")
      host.open({ kind: "image", path: entry.path, preview: true, split: null });
  }

  handles(action) {
    return action.type === "diagramSource" || action.type === "diagramOpen";
  }
}
