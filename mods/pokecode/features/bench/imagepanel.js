import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared } from "herdr";
import { writeFile } from "fs/promises";
import { exec as hostExec } from "../../shared/lib/io/commands.js";
import { pressed, typed } from "./chrome.js";
import { cacheKey } from "./gallerymodel.js";
import { copyImage, makePixelCopy, reveal } from "./media.js";
import { fileRef } from "./refs.js";
import { parseColor, resolveTokens, toHex } from "./theme.js";
import {
  actualState,
  fitState,
  frame,
  panBy,
  pinchFactor,
  pixelFactor,
  stepZoom,
  wheelFactor,
  zoomAround,
  zoomTo,
  constrain,
} from "./zoom.js";
import {
  actionButton,
  baseName,
  ensureCache,
  formatBytes,
  homeRelative,
  loadingView,
  noticeView,
  rootFor,
  stageImage,
  toolsDir,
  viewerHeader,
  viewerLimits,
} from "./viewerkit.js";
import { followLifecycle, registerClose } from "./lifecycle.js";

export const HINTS = [
  { keys: "+ −", label: "Zoom" },
  { keys: "0", label: "Fit" },
  { keys: "1", label: "1:1" },
];

export const CHECKER_TILE = 512;
export const CHECKER_CELL = 8;
export const MAX_TILES = 24;
export const ZOOM_POLICY = { duration: 120, easing: "ease-out" };
export const POKECODE_LAYOUT = "pokecode";

const ZOOM_KEYS = { "+": 1, "=": 1, "-": -1 };
const INFO_HEIGHT = 30;
const FAILURES = {
  type: {
    title: "Not a supported image",
    body: "Only png, jpg, gif, webp, heic, tiff, bmp and svg files open here.",
  },
  missing: { title: "File not found", body: "This image no longer exists on disk." },
  large: { title: "Image too large", body: "Images over 50 MB are not previewed." },
  cache: {
    title: "Cannot prepare the image",
    body: "The preview cache folder could not be created.",
  },
  decode: { title: "Cannot read this image", body: "The file could not be decoded." },
};

function paint(color) {
  const parsed = parseColor(color);
  return `fill="${toHex({ ...parsed, a: 1 })}" fill-opacity="${parsed.a.toFixed(3)}"`;
}

export function checkerSvg(first, second) {
  const side = CHECKER_TILE;
  const pair = CHECKER_CELL * 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}">`,
    `<defs><pattern id="c" width="${pair}" height="${pair}" patternUnits="userSpaceOnUse">`,
    `<rect width="${pair}" height="${pair}" ${paint(first)}/>`,
    `<rect x="${CHECKER_CELL}" width="${CHECKER_CELL}" height="${CHECKER_CELL}" ${paint(second)}/>`,
    `<rect y="${CHECKER_CELL}" width="${CHECKER_CELL}" height="${CHECKER_CELL}" ${paint(second)}/>`,
    "</pattern></defs>",
    `<rect width="${side}" height="${side}" fill="url(#c)"/>`,
    "</svg>",
    "",
  ].join("\n");
}

export function checkerKey(tokens) {
  return cacheKey({ path: `${tokens.checkerA}${tokens.checkerB}`, mtime: 0, size: 0 });
}

export function checkerTiles(view) {
  const tiles = [];
  for (let top = 0; top < view.height && tiles.length < MAX_TILES; top += CHECKER_TILE) {
    for (let left = 0; left < view.width && tiles.length < MAX_TILES; left += CHECKER_TILE) {
      tiles.push({ left, top });
    }
  }
  return tiles;
}

export function pixelOut(dir, displayPath, factor) {
  return `${dir}/${baseName(displayPath).replace(/\.png$/, "")}-x${factor}.png`;
}

export function infoLine(staged, zoom) {
  const { size } = staged;
  const parts = [staged.format, `${size.width} × ${size.height}`, formatBytes(staged.bytes)];
  return `${parts.join(" · ")} · ${Math.round(zoom * 100)}%`;
}

export function zoomFor(state, view, display) {
  if (state === null) return fitState(view, display);
  return constrain(state, view);
}

export default class ImagePanel extends View {
  get look() {
    return this.host.look;
  }

  init(props, cx) {
    this.host = props.host;
    registerClose(this.host, props.key, this, cx);
    this.exec = hostExec;
    this.limits = viewerLimits(this.host.config);
    this.request = props.request;
    this.path = this.request.path;
    this.root = rootFor(this.host, this.path);
    this.focused = false;
    this.status = { kind: "loading" };
    this.view = null;
    this.zoom = null;
    this.mode = "fit";
    this.pixel = false;
    this.pixelCopies = new Map();
    this.checkers = new Map();
    this.drag = null;
    this.animate = false;
    this.handle = cx.focus_handle();
    this.takeFocus(props.focused === true);
    cx.spawn((task) => this.load(task));
  }

  update(props) {
    this.takeFocus(props.focused === true);
    followLifecycle(this, props);
  }

  takeFocus(focused) {
    if (focused && !this.focused) this.handle.focus();
    this.focused = focused;
  }

  async load(cx) {
    const staged = await stageImage({ exec: this.exec, source: this.path, limits: this.limits });
    if (staged.ok) {
      this.status = { kind: "ready", staged };
      this.settle();
    }
    if (!staged.ok) this.status = { kind: "failed", reason: staged.reason };
    cx.notify();
    await this.writeCheckers();
    cx.notify();
  }

  async writeCheckers() {
    const dir = await ensureCache(this.exec, "checker");
    if (dir === null) return;
    for (const mode of ["dark", "light"]) {
      const tokens = resolveTokens(this.look.tables, mode);
      const key = checkerKey(tokens);
      if (this.checkers.has(key)) continue;
      const file = `${dir}/${key}.svg`;
      try {
        await writeFile(file, checkerSvg(tokens.checkerA, tokens.checkerB));
        this.checkers.set(key, homeRelative(file));
      } catch {
        return;
      }
    }
  }

  staged() {
    if (this.status.kind !== "ready") return null;
    return this.status.staged;
  }

  settle() {
    const staged = this.staged();
    if (staged === null || this.view === null) return;
    if (this.mode === "fit") this.zoom = fitState(this.view, staged.display);
    if (this.mode !== "fit") this.zoom = zoomFor(this.zoom, this.view, staged.display);
  }

  resize(size, cx) {
    const next = { width: Math.round(size.width), height: Math.round(size.height) };
    if (this.view?.width === next.width && this.view?.height === next.height) return;
    this.view = next;
    this.animate = false;
    this.settle();
    this.syncPixel(cx);
    cx.notify();
  }

  fit(cx) {
    this.mode = "fit";
    this.animate = true;
    this.settle();
    this.syncPixel(cx);
    cx.notify();
  }

  actual(cx) {
    const staged = this.staged();
    if (staged === null || this.view === null) return;
    this.mode = "actual";
    this.animate = true;
    this.zoom = actualState(this.view, staged.display);
    this.syncPixel(cx);
    cx.notify();
  }

  toggleScale(cx) {
    if (this.mode === "fit") {
      this.actual(cx);
      return;
    }
    this.fit(cx);
  }

  zoomBy(direction, cx) {
    if (this.zoom === null) return;
    this.mode = "free";
    this.animate = true;
    this.zoom = zoomTo(this.zoom, stepZoom(this.zoom.zoom, direction), this.view);
    this.syncPixel(cx);
    cx.notify();
  }

  wheel(event, cx) {
    if (this.zoom === null) return;
    this.mode = "free";
    if (event.modifiers.platform) {
      this.animate = true;
      this.zoom = zoomAround(
        this.zoom,
        wheelFactor(event.delta.y),
        event.local_position ?? this.centre(),
        this.view
      );
      this.syncPixel(cx);
    }
    if (!event.modifiers.platform) {
      this.animate = false;
      this.zoom = panBy(this.zoom, event.delta.x, event.delta.y, this.view);
    }
    cx.notify();
  }

  pinch(event, cx) {
    if (this.zoom === null) return;
    this.mode = "free";
    this.animate = true;
    const factor = pinchFactor(1, 1 + event.delta);
    this.zoom = zoomAround(this.zoom, factor, event.local_position ?? this.centre(), this.view);
    this.syncPixel(cx);
    cx.notify();
  }

  centre() {
    return { x: this.view.width / 2, y: this.view.height / 2 };
  }

  press(event, cx) {
    this.handle.focus();
    if (event.click_count === 2) {
      this.toggleScale(cx);
      return;
    }
    this.drag = { x: event.position.x, y: event.position.y };
    cx.notify();
  }

  move(event, cx) {
    if (this.drag === null || this.zoom === null) return;
    this.mode = "free";
    this.animate = false;
    this.zoom = panBy(
      this.zoom,
      event.position.x - this.drag.x,
      event.position.y - this.drag.y,
      this.view
    );
    this.drag = { x: event.position.x, y: event.position.y };
    cx.notify();
  }

  endDrag(cx) {
    if (this.drag === null) return;
    this.drag = null;
    cx.notify();
  }

  togglePixel(cx) {
    this.pixel = !this.pixel;
    this.syncPixel(cx);
    cx.notify();
  }

  pixelPlan() {
    const staged = this.staged();
    if (!this.pixel || staged === null || this.zoom === null) return null;
    return pixelFactor(this.zoom.zoom, staged.display);
  }

  syncPixel(cx) {
    const factor = this.pixelPlan();
    if (factor === null || this.pixelCopies.has(factor)) return;
    this.pixelCopies.set(factor, { state: "pending" });
    cx.spawn((task) => this.makePixel(factor, task));
  }

  async makePixel(factor, cx) {
    const staged = this.staged();
    const dir = await ensureCache(this.exec, "pixel");
    let copy = { state: "failed" };
    if (dir !== null) {
      const made = await makePixelCopy(
        this.exec,
        staged.path,
        pixelOut(dir, staged.path, factor),
        factor,
        toolsDir()
      );
      if (made !== null) copy = { state: "ready", url: homeRelative(made) };
    }
    this.pixelCopies.set(factor, copy);
    cx.notify();
  }

  imageUrl() {
    const factor = this.pixelPlan();
    const copy = this.pixelCopies.get(factor);
    if (copy?.state === "ready") return copy.url;
    return this.staged().url;
  }

  keyDown(event, cx) {
    const { modifiers } = event;
    if (modifiers.platform || modifiers.control || modifiers.alt || this.zoom === null) return;
    const key = event.key_char ?? event.key;
    if (key in ZOOM_KEYS) this.zoomBy(ZOOM_KEYS[key], cx);
    if (key === "0") this.fit(cx);
    if (key === "1") this.actual(cx);
  }

  async copyPicture() {
    const done = await copyImage(this.exec, this.staged().path, toolsDir());
    if (done) this.host.say("Image copied");
    if (!done) this.host.say("Could not copy the image");
  }

  copyPath(cx) {
    cx.write_to_clipboard(this.path);
    this.host.say("Path copied");
  }

  attach(cx) {
    const ref = fileRef({ path: this.path, thumb: homeRelative(this.staged().path) });
    if (ref !== null) this.host.refs.attach([ref], cx);
  }

  canAttach() {
    return shared("layout") === POKECODE_LAYOUT;
  }

  dispose() {
    this.drag = null;
  }

  headerActions() {
    const actions = [
      { id: "img-copy", label: "Copy image", run: () => this.copyPicture() },
      { id: "img-path", label: "Copy path", run: (_event, cx) => this.copyPath(cx) },
    ];
    if (this.canAttach())
      actions.push({ id: "img-chat", label: "Add to chat", run: (_event, cx) => this.attach(cx) });
    actions.push({
      id: "img-reveal",
      label: "Reveal in Finder",
      run: () => reveal(this.exec, this.path),
    });
    return actions;
  }

  zoomActions() {
    const pixelReady = this.pixelPlan() !== null;
    return [
      {
        id: "img-fit",
        label: "Fit",
        active: this.mode === "fit",
        run: (_event, cx) => this.fit(cx),
      },
      {
        id: "img-actual",
        label: "1:1",
        active: this.mode === "actual",
        run: (_event, cx) => this.actual(cx),
      },
      { id: "img-out", label: "−", run: (_event, cx) => this.zoomBy(-1, cx) },
      { id: "img-in", label: "+", run: (_event, cx) => this.zoomBy(1, cx) },
      {
        id: "img-pixel",
        label: "Pixels",
        active: this.pixel && pixelReady,
        run: (_event, cx) => this.togglePixel(cx),
      },
    ];
  }

  infoText(staged) {
    if (this.zoom === null)
      return `${staged.format} · ${staged.size.width} × ${staged.size.height}`;
    return infoLine(staged, this.zoom.zoom);
  }

  infoBar(tokens, fonts, staged) {
    return h_flex()
      .h(INFO_HEIGHT)
      .w_full()
      .flex_none()
      .items_center()
      .gap(6)
      .px(12)
      .bg(tokens.band)
      .border_t(1)
      .border_color(tokens.hairline)
      .child(
        typed(div(), fonts.mono, 11.5, tokens.t3)
          .flex_1()
          .min_w(0)
          .truncate()
          .child(this.infoText(staged))
      )
      .children(this.zoomActions().map((action) => actionButton(tokens, fonts, action)));
  }

  picture(tokens, staged) {
    if (this.zoom === null) return [];
    const box = frame(this.zoom);
    const slide = this.animate && !this.host.reduceMotion();
    return [
      image(this.imageUrl())
        .absolute()
        .left(box.left)
        .top(box.top)
        .w(box.width)
        .h(box.height)
        .when(slide, (el) =>
          el
            .transition("left", ZOOM_POLICY)
            .transition("top", ZOOM_POLICY)
            .transition("width", ZOOM_POLICY)
            .transition("height", ZOOM_POLICY)
        ),
    ];
  }

  checkerLayer(tokens) {
    const url = this.checkers.get(checkerKey(tokens));
    if (url === undefined || this.view === null) return [];
    return checkerTiles(this.view).map((tile) =>
      image(url).absolute().left(tile.left).top(tile.top).w(CHECKER_TILE).h(CHECKER_TILE)
    );
  }

  canvas(tokens, staged) {
    let cursor = "grab";
    if (this.drag !== null) cursor = "grabbing";
    return div()
      .id(`img-canvas-${baseName(this.path)}`)
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .bg(tokens.checkerA)
      .when(cursor === "grab", (el) => el.cursor_grab())
      .when(cursor === "grabbing", (el) => el.cursor_grabbing())
      .on_size_change((size, cx) => this.resize(size, cx))
      .on_scroll_wheel((event, cx) => this.wheel(event, cx))
      .on_pinch((event, cx) => this.pinch(event, cx))
      .on_mouse_down(
        "left",
        pressed((event, cx) => this.press(event, cx))
      )
      .on_mouse_move((event, cx) => this.move(event, cx))
      .on_mouse_up("left", (_event, cx) => this.endDrag(cx))
      .on_hover((hovered, cx) => {
        if (!hovered) this.endDrag(cx);
      })
      .children(this.checkerLayer(tokens))
      .children(this.picture(tokens, staged));
  }

  body(tokens, fonts) {
    const { kind } = this.status;
    if (kind === "loading")
      return loadingView(tokens, fonts, "Loading image", this.host.reduceMotion());
    if (kind === "failed")
      return noticeView(tokens, fonts, FAILURES[this.status.reason] ?? FAILURES.decode);
    const staged = this.staged();
    return v_flex()
      .flex_1()
      .min_h(0)
      .child(this.canvas(tokens, staged))
      .child(this.infoBar(tokens, fonts, staged));
  }

  render() {
    const tokens = this.look.tokens();
    const fonts = this.look.fonts();
    const staged = this.staged();
    const chips = [];
    if (staged !== null) chips.push({ label: staged.format });
    const header = viewerHeader(tokens, fonts, {
      title: this.path,
      chips,
      actions: this.headerActions(),
      width: this.view?.width ?? null,
    });
    return v_flex()
      .id(`image-${baseName(this.path)}`)
      .size_full()
      .min_h(0)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.keyDown(event, cx))
      .child(header)
      .child(this.body(tokens, fonts));
  }
}
