import { View } from "gpui-kit";
import { ScrollHandle } from "gpui-base";
import { checking, window } from "herdr";
import { DEFAULT_MASCOT } from "../../shared/lib/harness/harness.js";
import { createMarkPool } from "../../shared/ui/mascot/controllers/marks.js";
import { createTailFollow } from "../../shared/store/tail-store.js";
import { timed } from "../../shared/lib/io/stats.js";
import { createViewTimers } from "../../shared/lib/clock/timers.js";
import { safely } from "../../shared/lib/io/safely.js";
import { createTabMenu } from "./components/tab-menu.js";
import { cachedAgents, loadAgents } from "./controllers/tab-agents.js";
import { createChipRename } from "./components/chip-rename.js";
import { createChatHistory } from "./controllers/history.js";
import { RADIO_FOCUS_MS, RADIO_FOCUS_TRIES } from "./chat.constants.js";
import { freshAskUi, freshUi } from "./chat.model.js";
import { build } from "./chat.view.js";
import { makeAskInputs, refreshHeld } from "./controllers/asks.js";
import { holdProgressScroll, pickTab, takeInbox } from "./controllers/inbox.js";
import { makeMedia, syncMedia } from "./controllers/media.js";
import { createPulse } from "./controllers/pulse.js";
import { createRows, retain, rowsShown, followMoving } from "./controllers/rows.js";
import { createSignal } from "./controllers/signal.js";
import { harnessIn } from "./utils/harness.js";
import { shownView } from "./utils/scope.js";
import {
  derive,
  follow,
  isWorking,
  reconcileAgent,
  reconcileShell,
  reconcileWalker,
  sync,
  waitShown,
} from "./controllers/sync.js";

export class Chat extends View {
  moving = new Map();

  init(props, cx) {
    this.props = props ?? {};
    this.scroll = ScrollHandle.new();
    this.progressScrolls = new Map();
    holdProgressScroll(this);
    this.signal = createSignal();
    this.ui = freshUi(null);
    this.expanded = new Set();
    this.sending = new Set();
    this.pending = null;
    this.agentView = null;
    this.shellView = null;
    this.walkerMascot = DEFAULT_MASCOT;
    this.host = cx;
    this.rows = createRows();
    this.marks = createMarkPool(cx);
    this.mediaRev = 0;
    this.dirty = false;
    this.askUi = freshAskUi(null);
    this.askRoom = null;
    this.askAim = null;
    this.askPress = null;
    this.askPanel = undefined;
    this.askColumn = undefined;
    this.askArea = undefined;
    this.askLines = undefined;
    this.askList = null;
    this.askBanner = undefined;
    this.askScroll = null;
    this.askNote = null;
    this.askSeen = null;
    this.askHeld = null;
    this.heldDrafts = new Map();
    this.heldSent = new Set();
    this.heldLate = new Map();
    this.heldFocus = null;
    this.askFocus = null;
    this.history = null;
    this.tabMenu = null;
    this.rename = null;
    this.menu = null;
    this.menuFocus = null;
    this.inboxSeq = props?.inbox?.seq ?? 0;
    this.inputs = null;
    this.watched = null;
    this.media = null;
    this.files = null;
    this.gallery = null;
    this.mediaSignal = createSignal();
    this.mediaDue = false;
    this.tailer = createTailFollow(cx, {
      role: "shown",
      isRunning: () => isWorking(this),
      tickMs: null,
      onItems: (task) => {
        syncMedia(this);
        this.retain(task);
        this.pulse.ensure();
      },
    });
    this.timers = createViewTimers(cx, window);
    this.pulse = createPulse({
      timers: this.timers,
      due: () =>
        this.askHeld?.waiting === true ||
        (rowsShown(this) && (isWorking(this) || this.askSeen?.reading === true)),
      fire: (later) => {
        refreshHeld(this);
        followMoving(this, later);
        later.notify();
      },
    });
    if (checking()) return;
    makeAskInputs(this, cx);
    this.menuFocus = cx.focus_handle();
    this.heldFocus = [cx.focus_handle(), cx.focus_handle()];
    this.askScroll = ScrollHandle.new();
    this.radioFocus = cx.focus_handle();
    this.progressFocus = { cx, undo: cx.focus_handle(), first: cx.focus_handle() };
    this.radioScroll = ScrollHandle.new();
    this.claimRadioFocus = (left = RADIO_FOCUS_TRIES) => {
      cx.timer.after(RADIO_FOCUS_MS, () => {
        if (this.props.page !== "radio") return;
        if (!this.radioFocus.is_focused()) this.radioFocus.focus();
        if (left > 1) this.claimRadioFocus(left - 1);
      });
    };
    this.history = createChatHistory({
      cx,
      getLink: () => this.props.link,
      getNames: () => this.props.names ?? {},
      getHarness: () => harnessIn(shownView(this)).id,
      getTab: () => shownView(this).tab,
      focus: cx.focus_handle(),
      onOpen: (args) => this.props.handlers?.openSession?.(args),
    });
    this.tabMenu = createTabMenu({
      cx,
      focus: cx.focus_handle(),
      agents: { cached: cachedAgents, load: loadAgents },
      onPick: (action) => pickTab(this, action),
      onDismiss: () => this.props.handlers?.focusComposer?.(),
    });
    this.rename = createChipRename({
      cx,
      onSave: (chip, parsed) => this.props.handlers?.rename?.(chip, parsed),
    });
    follow(this, cx, "status");
    follow(this, cx, "limits");
    follow(this, cx, "usage");
    cx.spawn(async (cx) => {
      while ((await waitShown(this)) !== null) {
        safely("chat-loop", () => {
          sync(this);
          this.retain(cx);
        });
        if (this.props.open) cx.notify();
      }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        safely("chat-loop", () => {
          reconcileAgent(this, cx);
          const view = this.derive();
          reconcileShell(this, cx, view);
          reconcileWalker(this, view);
          if (this.retain(cx) || this.dirty) cx.notify();
          this.dirty = false;
          this.pulse.ensure();
        });
        await this.signal.wait();
      }
    });
    makeMedia(this, cx);
    sync(this);
    this.pulse.ensure();
  }

  update(props) {
    this.props = props ?? {};
    holdProgressScroll(this);
    this.history?.follow();
    takeInbox(this);
    sync(this);
    this.signal.fire();
  }

  retain(cx) {
    return retain(this, cx);
  }

  repaint() {
    this.dirty = true;
    this.signal.fire();
  }

  derive() {
    return derive(this);
  }

  render(cx) {
    this.timers?.resume();
    return timed("chat", () => build(this, cx));
  }
}
