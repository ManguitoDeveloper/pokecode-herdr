/** @import { PaperEnv, PaperPanel, PaperRecord, PaperRow } from "../../shared/theme/paper/paper.types.js" */
import { v_flex } from "gpui-base";
import {
  paperDiagramTheme,
  paperFonts,
  paperGeometry,
  paperOf,
  pickZoom,
} from "../../shared/theme/paper/paper.js";
import { diagramTheme } from "./mermaid.js";
import { codeCard, linkBand, readable } from "./papercolor.js";
import { layoutPaper, lineCount } from "./paperlayout.js";
import { measureLayer, pendingItems } from "./papermeasure.js";
import { paperRowView } from "./paperview.js";
import { withAlpha } from "./theme.js";
import { loadingView } from "./viewerkit.js";

const GIVE_UP_MS = 4000;
const STRONG_ALPHA = 0.18;

export class PaperState {
  /**
   * @param {PaperPanel} panel
   * @param {PaperEnv & { codeHeight: (entry: object) => number }} helpers
   * @param {number} width
   */
  constructor(panel, helpers, width) {
    this.panel = panel;
    this.helpers = helpers;
    /** @type {PaperRecord | null} */
    this.record = null;
    this.zoom = null;
    this.g = null;
    this.fonts = paperFonts({ pixel: null, small: null });
    this.items = [];
    this.asked = new Set();
    this.measures = new Map();
    this.cuts = new Map();
    this.ids = new Map();
    this.nextId = 0;
    this.colors = new Map();
    this.dirty = false;
    this.forced = false;
    this.settled = false;
    this.guard = null;
    this.sync(width);
  }

  get active() {
    return this.record !== null;
  }

  get blocking() {
    return this.active && !this.ready && !this.settled;
  }

  get ready() {
    return !this.active || this.forced || this.items.length === 0;
  }

  /** @param {number} width */
  sync(width) {
    const found = paperOf(this.panel.look.paper());
    const zoom = pickZoom(width);
    const record = zoom === null ? null : found;
    const next = record === null ? null : zoom;
    if (record?.id === this.record?.id && next === this.zoom) return false;
    this.record = record;
    this.zoom = next;
    this.forced = false;
    this.settled = false;
    this.g = null;
    this.asked.clear();
    this.measures.clear();
    this.colors.clear();
    this.release();
    if (record !== null) this.g = paperGeometry(record, zoom);
    return true;
  }

  theme(tokens) {
    if (!this.active) return diagramTheme(tokens);
    return paperDiagramTheme(this.record);
  }

  syntax(colors) {
    if (!this.active) return colors;
    const card = codeCard(this.record);
    return Object.fromEntries(
      Object.entries(colors).map(([name, color]) => [name, readable(color, card)])
    );
  }

  /** @param {PaperRow[]} rows */
  layout(rows) {
    this.dirty = false;
    if (!this.active) {
      this.items = [];
      return rows;
    }
    this.fonts = paperFonts(this.panel.look.fonts());
    const env = {
      codeHeight: (row) => this.helpers.codeHeight(this.panel.codes.get(row.line)),
      fitImage: this.helpers.fitImage,
    };
    const { measures, cuts } = this;
    const params = { paper: this.record, zoom: this.zoom, font: this.fonts.body };
    const result = layoutPaper({ ...params, rows, measures, env, cuts });
    this.items = result.items;
    const fresh = this.items.filter((item) => !this.asked.has(item.mk));
    if (fresh.length > 0) this.forced = false;
    this.asked = new Set(this.items.map((item) => item.mk));
    for (const mk of this.ids.keys()) if (!this.asked.has(mk)) this.ids.delete(mk);
    this.settled = this.settled || this.ready;
    if (this.ready) this.release();
    return result.rows;
  }

  release() {
    this.guard?.cancel();
    this.guard = null;
  }

  idOf(mk) {
    if (!this.ids.has(mk)) this.ids.set(mk, this.nextId++);
    return this.ids.get(mk);
  }

  measured(item, height, cx) {
    this.release();
    this.measures.set(item.mk, lineCount(height, item.pitch));
    this.dirty = true;
    cx.notify();
  }

  giveUp(cx) {
    this.guard = null;
    this.forced = true;
    this.dirty = true;
    cx.notify();
  }

  layerChildren() {
    const pending = pendingItems(this.items, this.measures);
    if (this.forced || pending.length === 0) return [];
    if (this.guard === null)
      this.guard = this.panel.cx.timer.after(GIVE_UP_MS, (cx) => this.giveUp(cx));
    const handlers = {
      idOf: (mk) => this.idOf(mk),
      onMeasured: (item, height, cx) => this.measured(item, height, cx),
    };
    return [measureLayer(pending, handlers)];
  }

  measuring(tokens, fonts) {
    return v_flex()
      .relative()
      .flex_1()
      .min_h(0)
      .on_size_change((size, cx) => this.panel.resize(size, cx))
      .child(loadingView(tokens, fonts, "Laying out the page", this.panel.host.reduceMotion()))
      .children(this.layerChildren());
  }

  palette(tokens) {
    const key = `${tokens.blue}:${tokens.readingT1}:${tokens.readingT3}`;
    if (!this.colors.has(key)) {
      const card = codeCard(this.record);
      this.colors.set(key, {
        card,
        link: tokens.blue,
        strong: withAlpha(this.record.ink, STRONG_ALPHA),
        band: linkBand(this.record, tokens.blue),
        codeInk: readable(tokens.readingT1, card),
        codeLabel: readable(tokens.readingT3, card),
      });
    }
    return this.colors.get(key);
  }

  rowView(row, tokens, fonts) {
    const ctx = {
      g: this.g,
      record: this.record,
      font: this.fonts.body,
      small: this.fonts.small,
      codes: this.panel.codes,
      calm: this.panel.host.reduceMotion(),
      tokens,
      fonts,
      ...this.palette(tokens),
    };
    return paperRowView(row, ctx);
  }
}
