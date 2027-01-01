import { View } from "gpui-kit";
import { v_flex, Editor, EditorState, InputState } from "gpui-base";
import { exec as hostExec, watchFolder } from "../../shared/lib/io/commands.js";
import { dropText, trackText } from "../../shared/ui/text-focus.js";
import { conflictBar, findBar, gotoBar } from "./editbars.js";
import { dropDraft, findDraft, hostDraftDeps, storeDraft } from "./drafts.js";
import {
  READ_ONLY_REASONS,
  REFUSAL_TEXT,
  checkAccess,
  guardFor,
  hostDeps,
  saveFile,
  sha256Of,
  utf8Length,
} from "./editsave.js";
import { findMatches, matchAt, matchLabel, replaceAll, seedQuery, stepFrom } from "./findmodel.js";
import { grammarFor } from "./langmap.js";
import { openInEditor } from "./media.js";
import {
  baseName,
  countLines,
  fileFollower,
  formatBytes,
  loadingView,
  loadText,
  noticeFor,
  noticeView,
  panelHeader,
  pluralLines,
  rootFor,
  viewerLimits,
} from "./viewerkit.js";
import { followLifecycle } from "./lifecycle.js";

export const HINTS = [
  { keys: "⌘S", label: "Save" },
  { keys: "⌘F", label: "Find" },
  { keys: "⌃G", label: "Go to line" },
];

const FONT_SIZE = 12;
const DRAFT_DELAY_MS = 3000;
const GOTO_INPUT = /^\s*(\d+)(?::(\d+))?\s*$/;

export function offsetOfLine(text, line) {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return offset;
    offset = next + 1;
  }
  return offset;
}

export function offsetOfPlace(text, line, col = 1) {
  const start = offsetOfLine(text, line);
  let lineEnd = text.indexOf("\n", start);
  if (lineEnd < 0) lineEnd = text.length;
  return Math.min(lineEnd, start + Math.max(0, col - 1));
}

export function lineOfOffset(text, offset) {
  let line = 1;
  let from = text.indexOf("\n");
  while (from >= 0 && from < offset) {
    line += 1;
    from = text.indexOf("\n", from + 1);
  }
  return line;
}

export function parsePlace(input, total) {
  const found = GOTO_INPUT.exec(String(input ?? ""));
  if (!found || total < 1) return null;
  const line = Math.min(total, Math.max(1, Number(found[1])));
  return { line, col: Math.max(1, Number(found[2] ?? 1)) };
}

export function editorOptions({ text, grammar, fonts, colors }, overrides = {}) {
  const options = {
    value: text,
    font_size: FONT_SIZE,
    line_numbers: true,
    folding: true,
    readonly: true,
    soft_wrap: false,
    syntax: colors,
  };
  if (grammar !== null) options.language = grammar;
  if (fonts.mono !== null) options.font_family = fonts.mono;
  return { ...options, ...overrides };
}

export function readOnlyChip(reason) {
  return READ_ONLY_REASONS[reason] ?? "Read-only";
}

function freshFind() {
  return {
    open: false,
    query: "",
    caseSensitive: false,
    wholeWord: false,
    matches: [],
    capped: false,
    index: -1,
    note: null,
    focused: false,
  };
}

export default class EditorPanel extends View {
  get look() {
    return this.host.look;
  }

  init(props, cx) {
    this.cx = cx;
    this.host = props.host;
    this.key = props.key;
    this.exec = hostExec;
    this.deps = hostDeps(hostExec);
    this.limits = viewerLimits(this.host.config);
    this.request = props.request;
    this.path = this.request.path;
    this.root = rootFor(this.host, this.path);
    this.focused = false;
    this.lookTick = props.lookTick ?? 0;
    this.width = null;
    this.grammar = grammarFor(this.path);
    this.status = { kind: "loading" };
    this.editor = null;
    this.total = 0;
    this.access = null;
    this.loaded = "";
    this.dirty = false;
    this.saving = false;
    this.conflict = false;
    this.hidden = false;
    this.disposed = false;
    this.follower = null;
    this.drafts = hostDraftDeps(hostExec);
    this.draft = null;
    this.draftTimer = null;
    this.draftOnDisk = false;
    this.unsubscribe = null;
    this.reassessing = false;
    this.seenCommand = props.command?.seq ?? 0;
    this.gotoOpen = false;
    this.find = freshFind();
    this.handle = cx.focus_handle();
    this.gotoInput = InputState.new({ placeholder: "Line or line:column" });
    this.gotoInput.on("submit", (_event, inner) => this.submitGoto(inner));
    this.queryInput = InputState.new({ placeholder: "Find" });
    this.queryInput.on("change", () => this.queryChanged());
    this.queryInput.on("submit", () => this.stepFind(1));
    trackText(this.queryInput, { changed: (on) => this.focusFind(on) });
    this.replaceInput = InputState.new({ placeholder: "Replace" });
    this.replaceInput.on("submit", () => this.replaceOne());
    trackText(this.gotoInput);
    trackText(this.replaceInput);
    this.host.onClose?.(this.key, (reason) => this.leave(reason));
    this.takeFocus(props.focused === true);
    cx.spawn((task) => this.load(task));
    cx.spawn((task) => this.follow(task));
  }

  update(props) {
    this.takeFocus(props.focused === true);
    if ((props.lookTick ?? 0) !== this.lookTick) {
      this.lookTick = props.lookTick ?? 0;
      this.recolor();
    }
    if (props.request !== this.request) this.show(props.request);
    followLifecycle(this, props, this.cx);
    this.runCommand(props.command);
  }

  takeFocus(focused) {
    if (focused && !this.focused) {
      if (this.editor !== null) this.editor.focus();
      if (this.editor === null) this.handle.focus();
      if (this.access?.reason === "outside") this.cx.spawn(() => this.reassess());
    }
    this.focused = focused;
  }

  runCommand(command) {
    if (command === null || command === undefined || command.seq === this.seenCommand) return;
    this.seenCommand = command.seq;
    if (command.name === "save") this.cx.spawn(() => this.save());
    if (command.name === "find") this.openFind();
  }

  repoNow() {
    return this.host.store?.repoOf?.(this.path) ?? null;
  }

  guardNow() {
    if (typeof this.host.store?.ensureGuard === "function")
      return this.host.store.ensureGuard().catch(() => null);
    return guardFor(this.exec, this.host.config);
  }

  async assess(bytes, text) {
    return checkAccess({
      exec: this.exec,
      repo: this.repoNow(),
      guard: await this.guardNow(),
      path: this.path,
      bytes,
      maxBytes: this.limits.maxEditable,
      text,
    });
  }

  async load(cx) {
    const result = await loadText({
      exec: this.exec,
      path: this.path,
      cap: this.limits.maxRead,
      limits: this.limits,
    });
    this.status = result;
    if (result.kind === "text") {
      this.loaded = result.text;
      this.access = await this.assess(result.bytes, result.text);
      this.build(result.text);
      this.watchStore();
      await this.offerDraft();
    }
    cx.notify();
  }

  watchStore() {
    if (this.access?.reason !== "outside") {
      this.unwatchStore();
      return;
    }
    if (
      this.unsubscribe !== null ||
      this.disposed ||
      typeof this.host.store?.subscribe !== "function"
    )
      return;
    this.unsubscribe = this.host.store.subscribe(this, this.cx);
  }

  unwatchStore() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  storeChanged(_cx) {
    if (this.access?.reason !== "outside") {
      this.unwatchStore();
      return;
    }
    this.cx.spawn(() => this.reassess());
  }

  async reassess() {
    if (this.editor === null || this.access?.reason !== "outside" || this.reassessing) return;
    this.reassessing = true;
    try {
      const access = await this.assess(this.status.bytes, this.loaded);
      if (access.ok === this.access.ok && access.reason === this.access.reason) return;
      this.access = access;
      this.root = rootFor(this.host, this.path);
      const range = this.editor.selected_range();
      this.build(this.editor.value());
      this.editor.set_selected_range(range);
      this.watchStore();
      await this.offerDraft();
      this.cx.notify();
    } finally {
      this.reassessing = false;
    }
  }

  async offerDraft() {
    if (!this.editable() || this.draft !== null) return;
    this.draft = await findDraft(this.drafts, this.path, this.loaded);
    if (this.draft !== null) this.draftOnDisk = true;
  }

  restoreDraft() {
    const draft = this.draft;
    this.draft = null;
    if (draft === null || !this.editable()) return;
    this.editor.set_value(draft.text);
    this.refreshDirty();
  }

  discardDraft(cx) {
    this.draft = null;
    this.draftOnDisk = false;
    this.cx.spawn(() => dropDraft(this.drafts, this.path));
    cx.notify();
  }

  scheduleDraft() {
    if (this.draftTimer !== null) return;
    this.draftTimer = this.cx.timer.after(DRAFT_DELAY_MS, () => {
      this.draftTimer = null;
      this.cx.spawn(() => this.flushDraft());
    });
  }

  async flushDraft() {
    if (!this.editable() || !this.dirty) return;
    this.draftOnDisk = await this.writeDraft(this.editor.value());
  }

  writeDraft(text) {
    return storeDraft(this.drafts, {
      path: this.path,
      text,
      base: sha256Of(this.loaded),
      at: Date.now(),
    });
  }

  clearDraft() {
    this.draftTimer?.cancel();
    this.draftTimer = null;
    if (!this.draftOnDisk) return;
    this.draftOnDisk = false;
    this.cx.spawn(() => dropDraft(this.drafts, this.path));
  }

  leave(reason) {
    this.draftTimer?.cancel();
    this.draftTimer = null;
    if (this.dirty && this.editable()) {
      if (reason === "window") this.writeDraft(this.editor.value());
      if (reason !== "window") this.clearDraft();
    }
    this.dispose();
  }

  build(text) {
    this.editor?.release();
    const editable = this.access?.ok === true;
    this.editor = EditorState.new(
      editorOptions(
        { text, grammar: this.grammar, fonts: this.look.fonts(), colors: this.look.syntaxColors() },
        { readonly: !editable }
      )
    );
    if (editable) {
      this.editor.on("change", () => this.refreshDirty());
      trackText(this.editor);
    }
    this.total = countLines(text);
    if (this.request.line > 0) this.moveTo(this.request.line, this.request.col);
  }

  recolor() {
    if (this.editor === null) return;
    const range = this.editor.selected_range();
    this.build(this.editor.value());
    this.editor.set_selected_range(range);
    if (this.focused) this.editor.focus();
    this.cx.notify();
  }

  refreshDirty() {
    if (this.editor === null) return;
    const value = this.editor.value();
    const dirty = value !== this.loaded;
    this.total = countLines(value);
    if (this.find.open) this.refreshMatches(false);
    if (dirty !== this.dirty) {
      this.dirty = dirty;
      this.host.setDirty(this.key, dirty);
    }
    if (dirty) this.scheduleDraft();
    if (!dirty) this.clearDraft();
    this.cx.notify();
  }

  moveTo(line, col) {
    if (this.editor === null) return;
    const offset = offsetOfPlace(this.editor.value(), line, col);
    this.editor.set_selected_range({ start: offset, end: offset });
  }

  show(request) {
    this.request = request;
    if (request.line > 0) this.moveTo(request.line, request.col);
  }

  currentLine() {
    if (this.editor === null) return 0;
    return lineOfOffset(this.editor.value(), this.editor.selected_range().start);
  }

  openExternal() {
    return openInEditor(this.exec, this.path, this.currentLine());
  }

  editable() {
    return this.editor !== null && this.access?.ok === true;
  }

  async save() {
    if (!this.editable()) {
      this.host.say(this.readOnlyText());
      return;
    }
    if (this.saving) return;
    if (!this.dirty) {
      this.host.say("Nothing to save.");
      return;
    }
    this.saving = true;
    this.cx.notify();
    const text = this.editor.value();
    let result = null;
    try {
      const guard = await this.guardNow();
      result = await saveFile(
        { path: this.path, text, expected: this.loaded, repo: this.repoNow(), guard },
        this.deps
      );
    } catch (error) {
      result = { ok: false, reason: "failed", detail: String(error?.message ?? error) };
    } finally {
      this.saving = false;
    }
    this.finishSave(result, text);
  }

  readOnlyText() {
    if (this.access === null || this.access.ok) return "Nothing to save.";
    const why = "detail" in this.access ? this.access.detail : REFUSAL_TEXT[this.access.reason];
    return `Read-only. ${why}`;
  }

  finishSave(result, text) {
    if (result.ok) {
      this.loaded = text;
      this.conflict = false;
      this.status = { ...this.status, bytes: utf8Length(text) };
      this.refreshDirty();
      this.host.say(`Saved ${baseName(this.path)}`);
      this.host.saved?.(this.access.real);
      return;
    }
    this.host.saveFailed?.(this.key);
    if (result.reason === "stale") this.conflict = true;
    if (result.reason === "refused") this.host.say(`Save refused. ${result.detail ?? ""}`.trim());
    if (result.reason === "failed") this.host.say(`Could not save. ${result.detail ?? ""}`.trim());
    this.cx.notify();
  }

  readDisk() {
    return loadText({
      exec: this.exec,
      path: this.path,
      cap: this.limits.maxRead,
      limits: this.limits,
    });
  }

  adopt(result) {
    const range = this.editor.selected_range();
    this.loaded = result.text;
    this.status = result;
    this.conflict = false;
    this.editor.set_value(result.text);
    const end = Math.min(range.end, result.text.length);
    this.editor.set_selected_range({ start: Math.min(range.start, end), end });
    this.refreshDirty();
  }

  async reloadFromDisk() {
    const result = await this.readDisk();
    if (result.kind !== "text") {
      this.host.say("Could not read the file from disk.");
      return;
    }
    this.adopt(result);
  }

  async overwrite() {
    const result = await this.readDisk();
    if (result.kind !== "text") {
      this.host.say("The file is gone from disk.");
      return;
    }
    this.loaded = result.text;
    this.conflict = false;
    this.refreshDirty();
    await this.save();
  }

  async diskChanged() {
    if (this.saving || this.editor === null) return;
    const result = await this.readDisk();
    if (result.kind !== "text" || result.text === this.loaded) return;
    if (this.dirty) {
      this.conflict = true;
      this.cx.notify();
      return;
    }
    this.adopt(result);
  }

  async follow() {
    if (this.follower !== null || this.hidden) return;
    this.follower = fileFollower({ watch: watchFolder, path: this.path });
    await this.follower.run(() => this.diskChanged());
  }

  setVisible(visible) {
    this.hidden = !visible;
    if (!visible) {
      this.follower?.stop();
      this.follower = null;
      return;
    }
    if (this.follower !== null) return;
    this.cx.spawn(async () => {
      await this.diskChanged();
      await this.follow();
    });
  }

  toggleGoto(cx) {
    this.gotoOpen = !this.gotoOpen;
    if (this.gotoOpen) this.gotoInput.focus();
    if (!this.gotoOpen) this.editor?.focus();
    cx.notify();
  }

  submitGoto(cx) {
    const place = parsePlace(this.gotoInput.value(), this.total);
    this.gotoOpen = false;
    this.gotoInput.set_value("");
    if (place !== null) this.moveTo(place.line, place.col);
    this.editor?.focus();
    cx.notify();
  }

  focusFind(focused) {
    this.find.focused = focused;
  }

  findOptions() {
    return { caseSensitive: this.find.caseSensitive, wholeWord: this.find.wholeWord };
  }

  refreshMatches(select) {
    const found = findMatches(this.editor.value(), this.find.query, this.findOptions());
    this.find.matches = found.matches;
    this.find.capped = found.capped;
    const range = this.editor.selected_range();
    this.find.index = matchAt(found.matches, range);
    if (select && found.matches.length > 0)
      this.selectMatch(stepFrom(found.matches, { start: range.start, end: range.start }, 1));
  }

  selectMatch(index) {
    this.find.index = index;
    this.editor.set_selected_range(this.find.matches[index]);
  }

  openFind() {
    if (this.editor === null) return;
    const seed = seedQuery(this.editor.value(), this.editor.selected_range());
    if (seed !== "") {
      this.find.query = seed;
      this.queryInput.set_value(seed);
    }
    this.find.open = true;
    this.find.note = null;
    this.refreshMatches(false);
    this.queryInput.focus();
    this.cx.notify();
  }

  closeFind() {
    this.find = {
      ...freshFind(),
      query: this.find.query,
      caseSensitive: this.find.caseSensitive,
      wholeWord: this.find.wholeWord,
    };
    this.editor?.focus();
    this.cx.notify();
  }

  queryChanged() {
    if (this.editor === null) return;
    this.find.query = this.queryInput.value();
    this.find.note = null;
    this.refreshMatches(true);
    this.cx.notify();
  }

  toggleFind(option) {
    this.find[option] = !this.find[option];
    this.find.note = null;
    this.refreshMatches(true);
    this.cx.notify();
  }

  stepFind(direction) {
    const index = stepFrom(this.find.matches, this.editor.selected_range(), direction);
    if (index < 0) return;
    this.find.note = null;
    this.selectMatch(index);
    this.cx.notify();
  }

  replaceOne() {
    if (!this.editable() || !this.find.open) return;
    const range = this.editor.selected_range();
    let index = matchAt(this.find.matches, range);
    if (index < 0) index = stepFrom(this.find.matches, range, 1);
    if (index < 0) return;
    this.selectMatch(index);
    this.editor.replace(this.replaceInput.value());
    this.refreshDirty();
    this.stepFind(1);
  }

  replaceEvery() {
    const { matches, capped } = this.find;
    if (!this.editable() || matches.length === 0) return;
    if (capped) {
      this.host.say("Too many matches to replace at once. Narrow the search.");
      return;
    }
    const next = replaceAll(this.editor.value(), matches, this.replaceInput.value());
    const at = Math.min(this.editor.selected_range().start, next.length);
    this.editor.set_value(next);
    this.editor.set_selected_range({ start: at, end: at });
    this.refreshDirty();
    this.find.note = `Replaced ${matches.length}`;
    this.cx.notify();
  }

  keyDown(event, cx) {
    if (event.keystroke === "ctrl-g" && this.editor !== null) {
      cx.stop_propagation();
      this.toggleGoto(cx);
      return;
    }
    if (event.keystroke === "shift-enter" && this.find.open && this.find.focused) {
      cx.stop_propagation();
      this.stepFind(-1);
      return;
    }
    if (event.keystroke !== "escape") return;
    if (this.gotoOpen) {
      cx.stop_propagation();
      this.toggleGoto(cx);
      return;
    }
    if (this.find.open) {
      cx.stop_propagation();
      this.closeFind();
      return;
    }
    if (this.conflict) {
      cx.stop_propagation();
      this.conflict = false;
      cx.notify();
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unwatchStore();
    this.draftTimer?.cancel();
    this.draftTimer = null;
    this.follower?.stop();
    this.follower = null;
    dropText();
    this.editor?.release();
    this.gotoInput.release();
    this.queryInput.release();
    this.replaceInput.release();
    this.editor = null;
  }

  actions() {
    const open = { id: "code-vscode", label: "Open in VS Code", run: () => this.openExternal() };
    if (this.editor === null) return [open];
    const goto = {
      id: "code-goto",
      label: "Go to line",
      active: this.gotoOpen,
      run: (_event, cx) => this.toggleGoto(cx),
    };
    const find = {
      id: "code-find",
      label: "Find",
      active: this.find.open,
      run: () => (this.find.open ? this.closeFind() : this.openFind()),
    };
    const save = {
      id: "code-save",
      label: this.saving ? "Saving…" : "Save",
      disabled: !this.dirty || this.saving,
      run: () => this.cx.spawn(() => this.save()),
    };
    if (!this.editable()) return [find, goto, open];
    return [save, find, goto, open];
  }

  chips() {
    if (this.status.kind !== "text") return [];
    const chips = [
      { label: this.grammar ?? "plain text" },
      { label: pluralLines(this.total) },
      { label: formatBytes(this.status.bytes) },
    ];
    if (this.access !== null && !this.access.ok)
      chips.push({ label: readOnlyChip(this.access.reason), outline: true });
    if (this.dirty) chips.push({ label: "Unsaved", outline: true });
    return chips;
  }

  findView() {
    const { find } = this;
    const label =
      find.note ??
      matchLabel({
        query: find.query,
        count: find.matches.length,
        index: find.index,
        capped: find.capped,
      });
    const finds = [
      { id: "find-prev", label: "↑", run: () => this.stepFind(-1) },
      { id: "find-next", label: "↓", run: () => this.stepFind(1) },
      {
        id: "find-case",
        label: "Aa",
        active: find.caseSensitive,
        run: () => this.toggleFind("caseSensitive"),
      },
      {
        id: "find-word",
        label: "Word",
        active: find.wholeWord,
        run: () => this.toggleFind("wholeWord"),
      },
      { id: "find-close", label: "✕", run: () => this.closeFind() },
    ];
    let replaces = [];
    if (this.editable()) {
      replaces = [
        {
          id: "replace-one",
          label: "Replace",
          disabled: find.matches.length === 0,
          run: () => this.replaceOne(),
        },
        {
          id: "replace-all",
          label: "Replace all",
          disabled: find.matches.length === 0,
          run: () => this.replaceEvery(),
        },
      ];
    }
    return { queryInput: this.queryInput, replaceInput: this.replaceInput, label, finds, replaces };
  }

  conflictView() {
    return {
      title: "Changed on disk",
      body: "Reload drops your edits. Overwrite saves yours over the new version.",
      actions: [
        {
          id: "conflict-reload",
          label: "Reload",
          run: () => this.cx.spawn(() => this.reloadFromDisk()),
        },
        {
          id: "conflict-overwrite",
          label: "Overwrite",
          run: () => this.cx.spawn(() => this.overwrite()),
        },
        {
          id: "conflict-keep",
          label: "Keep editing",
          run: (_event, cx) => this.dismissConflict(cx),
        },
      ],
    };
  }

  draftView() {
    return {
      title: "Unsaved changes found",
      body: "This file had edits that were never saved. Restore them or start from the file on disk.",
      actions: [
        { id: "draft-restore", label: "Restore", run: () => this.restoreDraft() },
        { id: "draft-discard", label: "Discard", run: (_event, cx) => this.discardDraft(cx) },
      ],
    };
  }

  dismissConflict(cx) {
    this.conflict = false;
    cx.notify();
  }

  body(tokens, fonts) {
    const { kind } = this.status;
    if (kind === "loading")
      return loadingView(tokens, fonts, "Loading file", this.host.reduceMotion());
    if (kind !== "text") {
      const actions = [];
      if (kind === "large" || kind === "binary") {
        actions.push({
          id: "code-notice-vscode",
          label: "Open in VS Code",
          run: () => this.openExternal(),
        });
      }
      return noticeView(tokens, fonts, { ...noticeFor(kind, this.status.bytes), actions });
    }
    return Editor.new(this.editor).flex_1().min_h(0);
  }

  onWidth(size, cx) {
    const width = Math.round(size.width);
    if (width === this.width) return;
    this.width = width;
    cx.notify();
  }

  render() {
    const tokens = this.look.tokens();
    const fonts = this.look.fonts();
    const header = panelHeader(tokens, fonts, this);
    return v_flex()
      .id(`code-${baseName(this.path)}`)
      .size_full()
      .min_h(0)
      .on_size_change((size, cx) => this.onWidth(size, cx))
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.keyDown(event, cx))
      .child(header)
      .when(this.draft !== null, (el) => el.child(conflictBar(tokens, fonts, this.draftView())))
      .when(this.conflict, (el) => el.child(conflictBar(tokens, fonts, this.conflictView())))
      .when(this.gotoOpen, (el) =>
        el.child(gotoBar(tokens, fonts, { input: this.gotoInput, total: this.total }))
      )
      .when(this.find.open, (el) => el.child(findBar(tokens, fonts, this.findView())))
      .child(this.body(tokens, fonts));
  }
}
