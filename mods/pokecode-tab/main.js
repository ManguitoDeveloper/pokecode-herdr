import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  appHome,
  checking,
  focused,
  fonts,
  home,
  panes,
  props,
  readTextFile,
  run,
  shared,
  theme,
} from "herdr";
import {
  CHATS_FILE,
  CONFIG_DIR,
  CONFIG_FILE,
  COPIED_MS,
  KRABBY,
  LAYOUT_NAME,
  LOOK_FILE,
  LOOK_SHARED_KEY,
  POLL_MS,
  createChatsFeed,
  modeOf,
  ownTabId,
  paletteOf,
  parseLook,
  pickFont,
  placeholderOf,
  resumeCommand,
  shownRecently,
  stateDirOf,
} from "./model.js";

const BAND_HEIGHT = 34;
const BUTTON_HEIGHT = 32;
const DOT = 8;
const KRABBY_SIZE = 36;
const PIXEL_SIZE = 12;

async function readText(path) {
  try {
    return await readTextFile(path);
  } catch {
    return null;
  }
}

const feed = createChatsFeed({ read: readText });

function inFont(el, family) {
  return el.when(typeof family === "string", (node) => node.font_family(family));
}

function button(id, label, { fill, ink, hover, font }, onClick) {
  return inFont(h_flex(), font)
    .id(id)
    .flex_none()
    .h(BUTTON_HEIGHT)
    .px(14)
    .items_center()
    .justify_center()
    .rounded(8)
    .bg(fill)
    .text_color(ink)
    .text_size(13)
    .font_semibold()
    .cursor_pointer()
    .when(hover !== null, (el) => el.hover((s) => s.bg(hover)))
    .on_click((_event, cx) => onClick(cx))
    .child(label);
}

export default class PokeCodeTab extends View {
  init(_initial, cx) {
    this.chats = null;
    this.look = parseLook(null, null);
    this.copied = false;
    this.families = { pixel: null, body: null, mono: null };
    this.renderedAt = Date.now();
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.loadLook();
      for (;;) {
        if (shownRecently(this.renderedAt, Date.now())) await this.loadChats(cx);
        await cx.sleep(POLL_MS);
      }
    });
  }

  async loadLook() {
    const root = `${appHome()}/${CONFIG_DIR}`;
    this.look = parseLook(
      await readText(`${root}/${CONFIG_FILE}`),
      await readText(`${root}/${LOOK_FILE}`)
    );
    const installed = fonts();
    for (const voice of Object.keys(this.families))
      this.families[voice] = pickFont(this.look.families, voice, installed);
  }

  async loadChats(cx) {
    const next = await feed.load(`${stateDirOf(this.look, home())}/${CHATS_FILE}`);
    if (next === this.chats) return;
    this.chats = next;
    cx.notify();
  }

  copyResume(info, cx) {
    const command = resumeCommand(info.cwd, info.session);
    if (!command) return;
    cx.write_to_clipboard(command);
    this.copied = true;
    cx.notify();
    cx.timer.after(COPIED_MS, (cx) => {
      this.copied = false;
      cx.notify();
    });
  }

  closeTab() {
    const own = props();
    const entry = this.chats?.[own?.chat];
    const id = ownTabId({ entry, given: own, panes: panes(), focus: focused() });
    if (id) run("tab.close", { id });
  }

  actions(info, palette) {
    const primary = {
      fill: palette.blue,
      ink: palette.onAccent,
      hover: null,
      font: this.families.body,
    };
    const quiet = {
      fill: palette.raise2,
      ink: palette.t1,
      hover: palette.hover,
      font: this.families.body,
    };
    if (info.kind === "ended")
      return [button("pokecode-tab-close", "Close", primary, () => this.closeTab())];
    const actions = [
      button("pokecode-tab-open", "Open in PokeCode", primary, () =>
        run("layout.switch", { name: LAYOUT_NAME })
      ),
    ];
    if (resumeCommand(info.cwd, info.session)) {
      actions.push(
        button("pokecode-tab-copy", this.copied ? "Copied" : "Copy resume command", quiet, (cx) =>
          this.copyResume(info, cx)
        )
      );
    }
    return actions;
  }

  message(info) {
    if (info.kind === "ended") return "This chat ended.";
    if (info.state === "terminal")
      return "This chat moved to a terminal tab. Bring it back from the chat drawer.";
    return "This chat lives in PokeCode's chat drawer.";
  }

  render(_cx) {
    this.renderedAt = Date.now();
    const own = props();
    const info = placeholderOf(this.chats, own?.chat);
    const palette = paletteOf(this.look, modeOf(this.look, shared(LOOK_SHARED_KEY)), theme());
    const { pixel, body } = this.families;
    return v_flex()
      .size_full()
      .bg(palette.fill)
      .child(
        h_flex()
          .w_full()
          .flex_none()
          .h(BAND_HEIGHT)
          .px(12)
          .items_center()
          .bg(palette.band)
          .border_b(1)
          .border_color(palette.hairline)
          .child(
            inFont(div(), pixel).text_size(PIXEL_SIZE).text_color(palette.t1).child("POKECODE CHAT")
          )
      )
      .child(
        v_flex()
          .flex_1()
          .min_h_0()
          .px(24)
          .gap(12)
          .items_center()
          .justify_center()
          .child(image(KRABBY).flex_none().w(KRABBY_SIZE).h(KRABBY_SIZE))
          .child(
            inFont(div(), body)
              .max_w_full()
              .truncate()
              .text_size(18)
              .font_semibold()
              .text_color(palette.t1)
              .child(info.title)
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().flex_none().w(DOT).h(DOT).rounded_full().bg(palette[info.tone]))
              .child(
                inFont(div(), pixel)
                  .text_size(PIXEL_SIZE)
                  .text_color(palette[info.tone])
                  .child(info.label)
              )
          )
          .child(
            inFont(div(), body)
              .text_center()
              .text_size(13)
              .text_color(palette.t2)
              .child(this.message(info))
          )
          .child(h_flex().gap(8).items_center().children(this.actions(info, palette)))
      );
  }
}
