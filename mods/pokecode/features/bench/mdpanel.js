import { View, div, image, list } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, Scrollbar, TextView } from "gpui-base";
import { exec as hostExec, watchFolder } from "../../shared/lib/io/commands.js";
import { pulsing } from "../../shared/ui/pulse.js";
import { editorOptions } from "./editorpanel.js";
import { IMAGE_TYPES, cacheKey } from "./gallerymodel.js";
import { DiagramBoard } from "./mermaidboard.js";
import { DIAGRAM_VIEWS, diagramRows } from "./mermaidview.js";
import { grammarFor } from "./langmap.js";
import { openInEditor } from "./media.js";
import { PaperState } from "./paperstate.js";
import { splitMarkdown } from "./mdsplit.js";
import {
  countLines,
  dirName,
  displayPath,
  extensionOf,
  fileFollower,
  formatBytes,
  isInside,
  loadText,
  loadingView,
  noticeFor,
  noticeView,
  normalisePath,
  panelHeader,
  pluralLines,
  realPath,
  rootFor,
  stageImage,
  viewerLimits,
  webUrl,
} from "./viewerkit.js";
import { typed } from "./chrome.js";
import { LOADING_PULSE } from "./theme.js";
import { followLifecycle, registerClose } from "./lifecycle.js";

export const HINTS = [];
export const CODE_CAP = 40;
export const CODE_MAX = 2000;
export const COLUMN = 780;
export const IMAGE_LIMIT = 60;
export const MAX_DOC_LINKS = 6;

const GUTTER = 24;
const CODE_LINE = 19;
const CODE_PAD = 14;
const IMAGE_MAX_HEIGHT = 520;
const IMAGE_MIN_WIDTH = 120;
const DEFAULT_LIST_HEIGHT = 480;
const SCHEME = /^([a-z][a-z0-9+.-]*:|\/\/)/i;
const INLINE_LINK = /(!?)\[([^\]\n]+)\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const FENCE_ALIASES = {
  typescript: "ts",
  javascript: "js",
  shell: "sh",
  console: "sh",
  python: "py",
  rust: "rs",
  markdown: "md",
};

const HEADING_STYLES = {
  1: { family: "pixel", size: 24, color: "readingT1", top: 18, bold: false },
  2: { family: "pixel", size: 18, color: "readingT1", top: 16, bold: false },
  3: { family: "body", size: 15, color: "readingT1", top: 12, bold: true },
  4: { family: "body", size: 14, color: "readingT2", top: 10, bold: true },
};

export function plainHeading(text) {
  return String(text ?? "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/\*([^*]+)\*/g, "$1")
    .trim();
}

function resolveInside(target, file, root) {
  const text = String(target ?? "")
    .trim()
    .replace(/^<|>$/g, "");
  if (text === "" || text.startsWith("#") || SCHEME.test(text)) return null;
  let decoded = text.split(/[?#]/)[0];
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return null;
  }
  const scope = root ?? dirName(file);
  let base = dirName(file);
  if (decoded.startsWith("/")) base = scope;
  const path = normalisePath(`${base}/${decoded}`);
  if (!isInside(path, scope)) return null;
  return path;
}

export function docLinkPath(href, file, root) {
  const path = resolveInside(href, file, root);
  if (path === null || !/\.(md|markdown)$/i.test(path)) return null;
  return path;
}

export function imagePath(src, file, root) {
  const path = resolveInside(src, file, root);
  if (path === null || !IMAGE_TYPES.includes(extensionOf(path))) return null;
  return path;
}

export function docLinks(text, file, root) {
  const seen = new Set();
  const found = [];
  for (const match of text.matchAll(INLINE_LINK)) {
    if (match[1] === "!") continue;
    const path = docLinkPath(match[3], file, root);
    if (path === null || seen.has(path)) continue;
    seen.add(path);
    found.push({ label: plainHeading(match[2]), path });
    if (found.length === MAX_DOC_LINKS) break;
  }
  return found;
}

const AUTOLINK = /<([a-z][a-z0-9+.-]*:[^>\s]*)>/gi;
const LINK_DEFINITION = /^[ ]{0,3}\[[^\]\n]+\]:[ \t]*(\S+).*$/gm;
const ANCHOR_TAG = /<\/?a\b[^>]*>/gi;

function unwrapTarget(target) {
  return target.replace(/^<|>$/g, "");
}

export function safeLinks(text) {
  return text
    .replace(INLINE_LINK, (whole, bang, label, target) => {
      if (bang === "!" || webUrl(unwrapTarget(target)) !== null) return whole;
      return label;
    })
    .replace(AUTOLINK, (whole, target) => {
      if (webUrl(target) !== null) return whole;
      return target;
    })
    .replace(LINK_DEFINITION, (whole, target) => {
      if (webUrl(unwrapTarget(target)) !== null) return whole;
      return "";
    })
    .replace(ANCHOR_TAG, "");
}

export function annotateImage(segment, file, root) {
  if (segment.kind !== "image") return segment;
  return { ...segment, path: imagePath(segment.src, file, root) };
}

export function fenceGrammar(segment) {
  if (segment.kind === "frontmatter") return grammarFor("x.yaml");
  if (segment.kind === "mermaid") return null;
  const lang = segment.lang ?? "";
  return grammarFor(`x.${FENCE_ALIASES[lang] ?? lang}`);
}

export function fenceLabel(segment) {
  if (segment.kind === "frontmatter") return "front matter";
  if (segment.kind === "mermaid") return "mermaid";
  if (segment.lang) return segment.lang;
  return "text";
}

export function codeEntry(segment, { fonts, colors }) {
  const lines = segment.text.split("\n");
  const capped = lines.slice(0, CODE_CAP).join("\n");
  const options = { text: capped, grammar: fenceGrammar(segment), fonts, colors };
  const state = EditorState.new(editorOptions(options, { line_numbers: false, folding: false }));
  return {
    state,
    total: lines.length,
    full: segment.text,
    capped,
    expanded: false,
    label: fenceLabel(segment),
  };
}

export function codeHeight(entry) {
  let shown = entry.total;
  if (!entry.expanded) shown = Math.min(entry.total, CODE_CAP);
  return Math.min(shown, CODE_MAX) * CODE_LINE + CODE_PAD;
}

export function toggleEntry(entry) {
  entry.expanded = !entry.expanded;
  if (entry.expanded) entry.state.set_value(entry.full);
  if (!entry.expanded) entry.state.set_value(entry.capped);
}

export function fitImage(size, available) {
  const width = Math.max(IMAGE_MIN_WIDTH, available);
  const scale = Math.min(1, width / size.width, IMAGE_MAX_HEIGHT / size.height);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

function codeRows(segment, ctx) {
  const entry = ctx.codes.get(segment.line);
  const rows = [{ key: `c${segment.line}`, kind: "code", line: segment.line }];
  if (entry.total > CODE_CAP) {
    rows.push({
      key: `x${segment.line}`,
      kind: "more",
      line: segment.line,
      action: { type: "toggle", line: segment.line },
    });
  }
  return rows;
}

function mermaidRows(segment, ctx) {
  return diagramRows(segment, ctx.diagrams.get(segment.line), codeRows(segment, ctx));
}

function imageRows(segment, ctx, index) {
  const row = {
    key: `i${segment.line}-${index}`,
    kind: "image",
    alt: segment.alt,
    src: segment.src,
    remote: segment.remote,
  };
  const state = ctx.images.get(segment.path);
  if (segment.path === null || state === undefined)
    return [{ ...row, state: { status: "blocked" } }];
  if (state.status === "ready")
    return [
      { ...row, state, action: { type: "open", request: { kind: "image", path: state.source } } },
    ];
  return [{ ...row, state }];
}

function markdownRows(segment, ctx) {
  const rows = [{ key: `m${segment.line}`, kind: "md", text: safeLinks(segment.text) }];
  const links = docLinks(segment.text, ctx.file, ctx.root);
  links.forEach((link, n) => {
    const request = { kind: "markdown", path: link.path, preview: true, split: null };
    const display = displayPath(link.path, ctx.root ?? dirName(ctx.file));
    rows.push({
      key: `l${segment.line}-${n}`,
      kind: "doclink",
      label: link.label,
      display,
      action: { type: "open", request },
    });
  });
  return rows;
}

const ROW_BUILDERS = {
  heading: (segment) => [
    {
      key: `h${segment.line}`,
      kind: "heading",
      level: segment.level,
      text: plainHeading(segment.text),
    },
  ],
  md: markdownRows,
  code: codeRows,
  frontmatter: codeRows,
  mermaid: mermaidRows,
  image: imageRows,
};

const ROW_VIEWS = {
  heading: "headingRow",
  md: "markdownRow",
  code: "codeRow",
  more: "moreRow",
  diagram: "diagramRow",
  diagramfoot: "diagramRow",
  diagramnote: "diagramRow",
  doclink: "linkRow",
  image: "imageRow",
};

export function buildRows(segments, ctx) {
  return segments.flatMap((segment, index) => ROW_BUILDERS[segment.kind](segment, ctx, index));
}

export function pendingImages(segments, images) {
  const wanted = new Set();
  for (const segment of segments) {
    if (segment.kind === "image" && segment.path !== null && !images.has(segment.path))
      wanted.add(segment.path);
  }
  return [...wanted].slice(0, IMAGE_LIMIT);
}

export default class MarkdownPanel extends View {
  get look() {
    return this.host.look;
  }

  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    registerClose(this.host, props.key, this, cx);
    this.exec = hostExec;
    this.limits = viewerLimits(this.host.config);
    this.request = props.request;
    this.focused = props.focused === true;
    this.handle = cx.focus_handle();
    this.path = this.request.path;
    this.root = rootFor(this.host, this.path);
    this.uid = `md-${cacheKey({ path: this.path, mtime: 0, size: 0 })}`;
    this.status = { kind: "loading" };
    this.text = "";
    this.segments = [];
    this.codes = new Map();
    this.images = new Map();
    this.board = new DiagramBoard(this.host.mermaid);
    this.paper = new PaperState(this, { codeHeight, fitImage }, COLUMN);
    this.nudge = null;
    this.closed = false;
    this.lookTick = props.lookTick ?? 0;
    this.rows = [];
    this.rowsByKey = new Map();
    this.listHeight = DEFAULT_LIST_HEIGHT;
    this.contentWidth = COLUMN;
    this.scopeReal = null;
    this.follower = null;
    this.hidden = false;
    this.resuming = false;
    if (this.focused) this.handle.focus();
    cx.spawn((task) => this.start(task));
  }

  update(props) {
    const was = this.focused;
    this.host = props.host;
    this.request = props.request;
    this.focused = props.focused === true;
    if (this.focused && !was) this.handle.focus();
    followLifecycle(this, props, this.cx);
    if ((props.lookTick ?? 0) === this.lookTick) return;
    this.lookTick = props.lookTick ?? 0;
    if (!this.syncPaper()) this.renderDiagrams(this.cx);
  }

  async start(cx) {
    await this.load(cx);
    await this.stageImages(cx);
    await this.followLoop(cx);
  }

  async load(cx) {
    this.apply(await this.read());
    cx.notify();
  }

  read() {
    return loadText({
      exec: this.exec,
      path: this.path,
      cap: this.limits.maxCat,
      limits: this.limits,
    });
  }

  apply(result) {
    this.status = result;
    if (result.kind === "text" && result.text.trim() === "") this.status = { kind: "empty" };
    if (this.status.kind === "text") this.ingest(result.text);
  }

  ingest(text) {
    const expanded = new Set(
      [...this.codes].filter(([, entry]) => entry.expanded).map(([line]) => line)
    );
    this.releaseCodes();
    this.text = text;
    this.segments = splitMarkdown(text).map((segment) =>
      annotateImage(segment, this.path, this.root)
    );
    this.board.sync(this.segments, this.paper.theme(this.look.tokens()));
    const context = {
      fonts: this.look.fonts(),
      colors: this.paper.syntax(this.look.syntaxColors()),
    };
    for (const segment of this.segments) {
      if (segment.kind !== "code" && segment.kind !== "mermaid" && segment.kind !== "frontmatter")
        continue;
      const entry = codeEntry(segment, context);
      if (expanded.has(segment.line)) toggleEntry(entry);
      this.codes.set(segment.line, entry);
    }
    this.refreshRows();
  }

  releaseCodes() {
    for (const entry of this.codes.values()) entry.state.release();
    this.codes = new Map();
  }

  refreshRows() {
    const base = buildRows(this.segments, {
      file: this.path,
      root: this.root,
      codes: this.codes,
      images: this.images,
      diagrams: this.board.entries,
    });
    this.rows = this.paper.layout(base);
    this.rowsByKey = new Map(this.rows.map((row) => [row.key, row]));
  }

  async reload(cx) {
    const result = await this.read();
    if (result.kind === "text" && result.text === this.text) return;
    this.apply(result);
    cx.notify();
    await this.stageImages(cx);
    this.renderDiagrams(cx);
  }

  syncPaper() {
    if (!this.paper.sync(this.contentWidth)) return false;
    this.ingest(this.text);
    this.renderDiagrams(this.cx);
    return true;
  }

  renderDiagrams(cx) {
    if (this.closed) return Promise.resolve();
    const theme = this.paper.theme(this.look.tokens());
    const onChange = () => {
      this.refreshRows();
      cx.notify();
    };
    return this.board.draw({ theme, room: this.listHeight, onChange }).catch(() => undefined);
  }

  noteSeen(row) {
    if (!this.board.see(row.diagram) || this.nudge !== null) return;
    this.nudge = this.cx.timer.after(0, (task) => {
      this.nudge = null;
      this.renderDiagrams(task);
    });
  }

  async scope() {
    if (this.scopeReal === null)
      this.scopeReal = await realPath(this.exec, this.root ?? dirName(this.path));
    return this.scopeReal;
  }

  async stage(path) {
    const scope = await this.scope();
    const real = await realPath(this.exec, path);
    if (scope === null || real === null || !isInside(real, scope)) return { status: "failed" };
    const staged = await stageImage({ exec: this.exec, source: real, limits: this.limits });
    if (!staged.ok) return { status: "failed" };
    return {
      status: "ready",
      url: staged.url,
      width: staged.display.width,
      height: staged.display.height,
      source: real,
    };
  }

  async stageImages(cx) {
    for (const path of pendingImages(this.segments, this.images)) {
      this.images.set(path, { status: "loading" });
      this.refreshRows();
      cx.notify();
      this.images.set(path, await this.stage(path));
      this.refreshRows();
      cx.notify();
    }
  }

  async followLoop(cx) {
    if (this.follower !== null || this.hidden) return;
    this.follower = fileFollower({ watch: watchFolder, path: this.path });
    await this.follower.run(() => this.reload(cx));
  }

  setVisible(visible, cx) {
    this.hidden = !visible;
    if (!visible) {
      this.follower?.stop();
      this.follower = null;
      return;
    }
    if (this.follower !== null || this.resuming) return;
    this.resuming = true;
    cx.spawn(async (task) => {
      await this.reload(task);
      this.resuming = false;
      await this.followLoop(task);
    });
  }

  perform(action, cx) {
    if (action.type === "toggle") {
      toggleEntry(this.codes.get(action.line));
      cx.notify();
      return;
    }
    if (this.board.handles(action)) {
      this.board.perform(action, this.host);
      this.refreshRows();
      cx.notify();
      return;
    }
    this.host.open(action.request);
  }

  itemClick(key, cx) {
    const action = this.rowsByKey.get(key)?.action;
    if (action !== undefined) this.perform(action, cx);
  }

  get width() {
    return this.contentWidth;
  }

  resize(size, cx) {
    const height = Math.max(0, Math.round(size.height));
    const width = Math.round(size.width);
    if (height === this.listHeight && width === this.contentWidth) return;
    this.listHeight = height;
    this.contentWidth = width;
    this.syncPaper();
    cx.notify();
  }

  dispose() {
    this.follower?.stop();
    this.follower = null;
    this.closed = true;
    this.nudge?.cancel();
    this.paper.release();
    this.board.cancel();
    this.releaseCodes();
  }

  headingRow(row, tokens, fonts) {
    const style = HEADING_STYLES[Math.min(row.level, 4)];
    return typed(div(), fonts[style.family], style.size, tokens[style.color])
      .pt(style.top)
      .pb(4)
      .when(style.bold, (el) => el.font_semibold())
      .child(row.text);
  }

  markdownRow(row, _tokens, fonts) {
    return TextView.markdown(`md-${row.key}`, row.text)
      .selectable()
      .text_size(14)
      .when(fonts.body !== null, (el) => el.font_family(fonts.body))
      .py(4);
  }

  codeRow(row, tokens, fonts) {
    const entry = this.codes.get(row.line);
    return v_flex()
      .py(6)
      .child(
        v_flex()
          .w_full()
          .rounded(10)
          .overflow_hidden()
          .bg(tokens.readingWell)
          .child(
            h_flex()
              .h(24)
              .px(12)
              .items_center()
              .child(typed(div(), fonts.mono, 11, tokens.readingT3).flex_1().child(entry.label))
              .child(typed(div(), fonts.mono, 11, tokens.readingT3).child(pluralLines(entry.total)))
          )
          .child(Editor.new(entry.state).w_full().h(codeHeight(entry)))
      );
  }

  moreRow(row, tokens, fonts) {
    const entry = this.codes.get(row.line);
    let label = `Show all ${entry.total} lines`;
    if (entry.expanded) label = "Show fewer lines";
    return typed(div(), fonts.body, 12, tokens.blue).cursor_pointer().py(4).child(label);
  }

  diagramRow(row, tokens, fonts) {
    const room = Math.min(this.contentWidth, COLUMN) - GUTTER * 2;
    return DIAGRAM_VIEWS[row.kind](row, tokens, fonts, { room, calm: this.host.reduceMotion() });
  }

  linkRow(row, tokens, fonts) {
    return h_flex()
      .gap(8)
      .py(2)
      .cursor_pointer()
      .child(typed(div(), fonts.body, 13, tokens.blue).child(`↗ ${row.label}`))
      .child(typed(div(), fonts.mono, 11.5, tokens.readingT3).truncate().child(row.display));
  }

  imageRow(row, tokens, fonts) {
    const { state } = row;
    const note = (text) => typed(div(), fonts.mono, 12, tokens.readingT3).py(6).child(text);
    if (state.status === "ready") {
      const size = fitImage(
        { width: state.width, height: state.height },
        Math.min(this.contentWidth, COLUMN) - GUTTER * 2
      );
      return div()
        .py(6)
        .child(image(state.url).w(size.width).h(size.height).rounded(6).cursor_pointer());
    }
    if (state.status === "loading") {
      const waiting = note("Loading image");
      if (this.host.reduceMotion()) return waiting;
      return pulsing(waiting, LOADING_PULSE);
    }
    if (row.remote) return note(`Remote image not loaded: ${row.alt || row.src}`);
    return note(`Image not available: ${row.alt || row.src}`);
  }

  rowView(row, tokens, fonts) {
    if (this.paper.active) return this.paper.rowView(row, tokens, fonts);
    return v_flex()
      .w_full()
      .items_center()
      .child(this[ROW_VIEWS[row.kind]](row, tokens, fonts).w_full().max_w(COLUMN).px(GUTTER));
  }

  documentView(tokens, fonts) {
    if (this.paper.dirty) this.refreshRows();
    if (this.paper.blocking) return this.paper.measuring(tokens, fonts);
    const rows = list(
      `${this.uid}-list`,
      this.rows.length,
      (index) => this.rows[index].key,
      (index) => {
        this.noteSeen(this.rows[index]);
        return this.rowView(this.rows[index], tokens, fonts);
      }
    )
      .w_full()
      .h(this.listHeight)
      .on_item_click((key, cx) => this.itemClick(key, cx));
    return v_flex()
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .on_size_change((size, cx) => this.resize(size, cx))
      .children(this.paper.layerChildren())
      .child(rows)
      .child(Scrollbar.vertical(`${this.uid}-list`).absolute().inset_0());
  }

  body(tokens, fonts) {
    const { kind } = this.status;
    if (kind === "loading")
      return loadingView(tokens, fonts, "Loading document", this.host.reduceMotion());
    if (kind === "text") return this.documentView(tokens, fonts);
    const actions = [];
    if (kind === "large") {
      actions.push({
        id: "md-notice-vscode",
        label: "Open in VS Code",
        run: () => openInEditor(this.exec, this.path),
      });
    }
    return noticeView(tokens, fonts, { ...noticeFor(kind, this.status.bytes), actions });
  }

  chips() {
    if (this.status.kind !== "text") return [];
    return [
      { label: pluralLines(countLines(this.text)) },
      { label: formatBytes(this.status.bytes) },
    ];
  }

  actions() {
    const source = {
      id: "md-source",
      label: "Source",
      run: () => this.host.open({ kind: "code", path: this.path, preview: false, split: null }),
    };
    const external = {
      id: "md-vscode",
      label: "Open in VS Code",
      run: () => openInEditor(this.exec, this.path),
    };
    return [source, external];
  }

  render() {
    const tokens = this.look.tokens();
    const fonts = this.look.fonts();
    const header = panelHeader(tokens, fonts, this);
    return v_flex()
      .id(this.uid)
      .size_full()
      .min_h(0)
      .bg(tokens.readingGlassChat)
      .track_focus(this.handle)
      .child(header)
      .child(this.body(tokens, fonts));
  }
}
