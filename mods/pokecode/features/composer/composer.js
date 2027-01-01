import { View } from "gpui-kit";
import { TextareaState } from "gpui-base";
import { checking, home, readTextFile, shared, window } from "herdr";
import { createViewTimers } from "../../shared/lib/clock/timers.js";
import { exec } from "../../shared/lib/io/commands.js";
import { timed } from "../../shared/lib/io/stats.js";
import { dropText } from "../../shared/ui/text-focus.js";
import { createGuard } from "../bench/guard.js";
import { createFileCache } from "./components/popups/popups.js";
import { bindComposerKeys } from "./components/popups/utils/keys.js";
import { createSlashSources } from "./components/slash/slash.js";
import { AWAY_TICK_MS, TICK_MS } from "./composer.constants.js";
import { ATTACH_KEY, MAX_ROWS, relativeTo, promptsStale } from "./composer.model.js";
import { INBOX } from "./composer.registry.js";
import { build } from "./composer.view.js";
import {
  addFile,
  addImage,
  addLink,
  addText,
  hoverFrom,
  pasteImage,
  removeAttachment,
  attachWaiting,
  takeAttach,
  watchMentions,
} from "./controllers/attachments.js";
import { insertNewline, isEmpty, remember, switchChat } from "./controllers/draft.js";
import { escape, onTab } from "./controllers/keys.js";
import { park } from "./controllers/parked.js";
import { warmSlash } from "./controllers/popup-items.js";
import { openPicker, recheck, syncTrigger } from "./controllers/popup-link.js";
import { RESENDS } from "./controllers/resend.js";
import { runEnter } from "./controllers/send.js";
import { forgetStale, forgetUnreachable, warmModels } from "./controllers/settings.js";
import { insertAtStart, recall } from "./controllers/text.js";
import { makeVoice } from "./controllers/voice-link.js";
import { voiceButton } from "./components/controls.js";
import { freshTrack } from "./utils/edits.js";

export const enterSession = { submitSeen: false };

export class Composer extends View {
  init(props, cx) {
    this.cx = cx;
    this.props = props ?? {};
    this.inboxSeq = props?.inbox?.seq ?? 0;
    this.images = [];
    this.hover = null;
    this.loaded = null;
    this.stripHandlers = {
      hover: (id, hovered, cx) => hoverFrom(this, id, hovered, cx),
      remove: (item, cx) => removeAttachment(this, item, cx),
      tip: (item) => relativeTo(item.path, this.props.cwd),
    };
    this.drafts = new Map();
    this.held = new Map();
    /** @type {{ index: number, stash: string | null, drafted?: boolean }} */
    this.history = { index: -1, stash: null };
    this.parked = new Map();
    this.late = new Map();
    this.unanswered = new Map();
    this.prompts = null;
    this.recalled = null;
    this.popup = null;
    this.dismissed = null;
    this.replies = new Map();
    this.shown = new Map();
    this.changing = new Set();
    this.unreachable = new Map();
    this.sessions = new Map();
    this.stops = new Map();
    forgetUnreachable(this);
    this.warmed = new Set();
    this.inflight = new Map();
    this.closedPicker = null;
    this.files = createFileCache({ exec });
    this.pathGuard = props?.pathGuard ?? createGuard({ exec });
    this.slash = createSlashSources({ exec, readTextFile, home: home() });
    this.slashItems = null;
    this.voice = makeVoice(this);
    this.timers = createViewTimers(cx, window);
    this.synced = null;
    this.pickerFocus = cx.focus_handle();
    this.meterFocus = cx.focus_handle();
    this.error = null;
    this.notice = null;
    this.size = null;
    this.focused = false;
    this.shiftHeld = false;
    this.dirty = false;
    this.waking = false;
    this.counter = 0;
    this.lastAttach = shared(ATTACH_KEY)?.seq ?? 0;
    this.state = TextareaState.new({ rows: 1 });
    this.state.set_auto_grow(1, MAX_ROWS);
    this.track = freshTrack(this.state);
    this.bindHub();
    if (checking()) return;
    bindComposerKeys(cx);
    this.state.on("change", (_event, task) => this.onChange(task));
    this.state.on("submit", (event, task) => this.onSubmit(event, task));
    this.state.on("paste_other", (_event, task) => pasteImage(this, task));
    this.state.on("focus", (_event, task) => this.setFocused(true, task));
    this.state.on("blur", (_event, task) => this.setFocused(false, task));
    this.startTimers();
    warmModels(this, cx);
    warmSlash(this, cx);
    this.voice.sweep();
  }

  startTimers() {
    const tick = (task) => this.tick(task);
    this.timers.every(
      {
        name: "composer.tick",
        ms: TICK_MS,
        hidden: "pause",
        unfocusedMs: AWAY_TICK_MS,
        holds: () => this.voice.active(),
        needed: () => this.focused || this.dirty,
        refresh: tick,
      },
      tick
    );
  }

  update(props) {
    const next = props ?? {};
    const previous = this.props;
    this.props = next;
    this.bindHub();
    if (previous.working === true && next.working !== true) this.notice = null;
    forgetStale(this);
    forgetUnreachable(this);
    warmModels(this, this.cx);
    if (next.chat !== previous.chat) switchChat(this, previous.chat, next.chat);
    if (next.cwd !== previous.cwd || promptsStale(previous, next)) this.prompts = null;
    if (next.cwd !== previous.cwd) this.files.drop(previous.cwd);
    if (next.cwd !== previous.cwd || Boolean(next.terminal) !== Boolean(previous.terminal))
      this.slashItems = null;
    this.takeInbox(next.inbox);
    warmSlash(this, this.cx);
  }

  bindHub() {
    const hub = this.props.askHub;
    if (!hub) return;
    hub.focused = () => this.focused;
    hub.busy = () => this.focused || !isEmpty(this);
  }

  takeInbox(inbox) {
    if (!inbox || !(inbox.seq > this.inboxSeq)) return;
    this.inboxSeq = inbox.seq;
    (INBOX[inbox.action] ?? RESENDS[inbox.action])?.(this, this.cx, inbox.text);
  }

  tick(task) {
    takeAttach(this);
    if (this.voice.tick(task)) this.dirty = true;
    if (this.focused) warmSlash(this, task);
    recheck(this, task);
    if (!this.dirty) return;
    this.dirty = false;
    task.notify();
  }

  markDirty() {
    this.dirty = true;
    if (this.waking) return;
    this.waking = true;
    this.cx.timer.after(0, (task) => this.wake(task));
  }

  wake(task) {
    this.waking = false;
    if (this.dirty && this.timers.inventory().length > 0) this.tick(task);
  }

  takePendingAttach() {
    if (!attachWaiting(this)) return;
    this.cx.timer.after(0, (task) => this.tick(task));
  }

  setFocused(focused, cx) {
    this.focused = focused;
    if (focused) dropText();
    this.shiftHeld = false;
    this.timers.resume();
    if (focused) warmSlash(this, cx);
    cx.notify();
  }

  onChange(cx) {
    remember(this);
    watchMentions(this);
    this.error = null;
    if (this.history.index !== -1 && this.state.value() !== this.recalled) {
      park(this);
      this.history = { index: -1, stash: null };
    }
    if (this.history.index === -1) syncTrigger(this, cx);
    cx.notify();
  }

  onSubmit(event, cx) {
    enterSession.submitSeen = true;
    runEnter(this, { shift: event.shift === true, secondary: event.secondary === true }, cx);
  }

  wrapEnter(event, cx) {
    cx.stop_propagation();
    if (event.modifiers?.shift === true) {
      insertNewline(this, cx);
      return;
    }
    if (enterSession.submitSeen) return;
    runEnter(this, { shift: false, secondary: event.modifiers?.platform === true }, cx, true);
  }

  resized(size) {
    this.size = size;
  }

  render() {
    this.timers?.resume();
    this.takePendingAttach();
    return timed("composer", () => this.build());
  }

  build() {
    return build(this);
  }

  escape(_event, cx) {
    escape(this, cx);
  }

  onTab(_event, cx) {
    onTab(this, cx);
  }

  recallUp(_event, cx) {
    recall(this, "up", cx);
  }

  recallDown(_event, cx) {
    recall(this, "down", cx);
  }

  addImage(path) {
    addImage(this, path);
  }

  addFile(path, relative = null) {
    addFile(this, path, relative);
  }

  addLink(url, title) {
    addLink(this, url, title);
  }

  addText(text) {
    addText(this, text);
  }

  openPicker(kind, cx) {
    openPicker(this, kind, cx);
  }

  insertAtStart(text, cx) {
    insertAtStart(this, text, cx);
  }

  voiceButton(paint) {
    return voiceButton(this, paint);
  }
}
