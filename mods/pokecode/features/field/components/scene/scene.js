import { div, image } from "gpui-kit";
import { fonts } from "herdr";
import { v_flex, h_flex } from "gpui-base";
import {
  ASSETS,
  fieldPath,
  fieldRel,
  modPath,
  spriteOf,
  spritePath,
  spriteRel,
  uiPath,
} from "../../../../shared/assets/assets.js";
import { INSTANT } from "../../../../shared/ui/glass.js";
import { fieldBox, snap, snapSize } from "../../utils/pixel-box.js";
import { BAR, campRect } from "../../field.js";
import {
  FADE_MS,
  attackOf,
  footY,
  labelOf,
  showsTag,
  spriteFile,
  walking,
  where,
} from "../../controllers/herd.js";
import { thumbOf } from "../picker.js";
import { layerImages } from "../walker-layer.js";
import { coverOf } from "../../utils/cover.js";
import { frontOf } from "../../utils/shelter.js";
import { BOX_SHIFT, placeDialog } from "../../utils/dialog.js";
import { trainerPortrait, trainerSprite } from "../../../../shared/lib/roster/trainer.js";
import { TAG, pickedSkin } from "../../../../shared/theme/frame-kinds.js";
import {
  framedTag,
  tagFill,
  tagInk,
  tagInsets,
} from "../../../../shared/ui/frames/components/tag-frame.js";
import {
  BUBBLE_PAD_X,
  BUBBLE_PAD_Y,
  TAG_GAP,
  placeBubble,
  placeTag,
  tagChars,
  tagHeight,
  wrapText,
} from "../../../../shared/ui/frames/utils/tag-fit.js";
import { mascotPicture } from "../../../../shared/lib/harness/mascot-art.js";
import { harnessOf, mascotIdOf } from "../../../../shared/lib/harness/harness.js";
import { BUBBLE_FADE_MS, bubbleOf, bubbleOpacity, tagLines, widest } from "../../utils/callout.js";
import { lastSpeaker, newestTalk, sayLine, speciesOfKind, talkOf } from "../../utils/talk.js";
import { PLACEHOLDER_NAME } from "../../../../shared/lib/roster/species.js";
import { MOTION } from "../../../../shared/theme/tokens.js";
import { scopedId } from "../../controllers/world.js";
import {
  FILL,
  FRAME_PAD_X,
  FRAME_PAD_Y,
  SPEECH,
  frameCentre,
  frameLayout,
  skinFolder,
} from "../../../../shared/theme/window-skin.js";
import {
  sideTail,
  speechSkin,
  speechTail,
} from "../../../../shared/ui/frames/components/speech.js";
import { actorPolicy, followPolicy, legEnd } from "../../utils/motion.js";
import { trackOf } from "../../utils/placement.js";
import { pulsing } from "../../../../shared/ui/pulse.js";
import { creatureHarness, mixedTeams, teamColour, trainerHarness } from "./utils/team-accent.js";
import { withMenu } from "./controllers/scene-menu.js";
import { waterBoxes } from "./utils/water.js";

const TRAINER_ART = { file: ASSETS.krabby36, size: [36, 30], anchor: [18, 28] };
const KRABBY_THUMB = { width: 36, height: 30 };
const MARK = 32;
const GLYPHS = { blocked: "!", done: "✓" };
const TALK_GLYPH = "!";
const OFF_FONT = new Set(["✓"]);
const PULSE = { from: 0.35, to: 1, period: 900 };
const DIGIT_FONTS = ["Menlo", "SF Mono", "Monaco", "Courier New"];
const CARD_W = 232;
const CARD_H = 176;
const CARD_GAP = 8;
const NAME_GAP = 3;
const NAME_W = 120;
const HOP_LIFT = 10;
const HEART_RISE = 38;
const HEART_TEXT = 16;
const MARK_TEXT = 22;
const NAME_TEXT = 10;
const CARD_TITLE_TEXT = 13;
const CARD_LINE_TEXT = 12;
const CARD_SUB_TEXT = 11;
const ICON = 18;
const SMALL_TEXT = 9;
const SMALL_LIMIT = 11;
const CRISP_SIZES = [12, 18, 24];
const STAND_INS = {
  "—": "-",
  "–": "-",
  "−": "-",
  "→": ">",
  "←": "<",
  "✓": "v",
  "✔": "v",
  "✗": "x",
  "✕": "x",
  "✖": "x",
};
const LACKING = new RegExp(`[${Object.keys(STAND_INS).join("")}]`, "g");
const BUTTON_TEXT = 11;
const FALLBACK_PORTRAIT_SCALE = 3;
const REACH = Object.freeze({ creature: 60, trainer: 136, label: 220 });

let digitFont;

function digitFamily() {
  if (digitFont === undefined) {
    const installed = fonts();
    digitFont = DIGIT_FONTS.find((name) => installed.includes(name)) ?? null;
  }
  return digitFont;
}

function digitText(text) {
  const family = digitFamily();
  if (family === null) return text;
  return h_flex().children(
    text
      .split(/(\d+)/)
      .filter(Boolean)
      .map((part) => (/\d/.test(part) ? div().font_family(family).child(part) : div().child(part)))
  );
}

function crisp(size) {
  return CRISP_SIZES.reduce((best, step) =>
    Math.abs(step - size) < Math.abs(best - size) ? step : best
  );
}

function pixelText(s, el, size) {
  if (s.fonts === null) return el.text_size(size);
  if (size <= SMALL_LIMIT) return el.font_family(s.fonts.small).text_size(SMALL_TEXT);
  return el.font_family(s.fonts.pixel).text_size(crisp(size));
}

function plain(s, text) {
  if (s.fonts === null) return text;
  return String(text).replace(LACKING, (char) => STAND_INS[char]);
}

function symbolText(s, el) {
  if (s.fonts === null) return el.text_size(BUTTON_TEXT).font_semibold();
  return el
    .when(typeof s.fonts.body === "string", (node) => node.font_family(s.fonts.body))
    .text_size(BUTTON_TEXT);
}

function weighted(s, el) {
  return el.when(s.fonts === null, (node) => node.font_semibold());
}

function areaOf(s) {
  if (s.area) return s.area;
  return { left: 0, top: BAR, width: s.size.width, height: s.size.height - BAR };
}

function reach(area) {
  return { width: area.left + area.width, height: area.top + area.height };
}

export function cameraPolicy(s) {
  if (s.bare) return null;
  if (s.snap || s.reduced) return INSTANT;
  if (s.move === "drawer") return s.drawer ?? INSTANT;
  if (s.move === "home") return MOTION.homeGlide;
  if (s.move) return INSTANT;
  return followPolicy(s);
}

function at(s, creature) {
  return s.snap ? where(creature, s.now) : creature.pos;
}

function onWorld(s, point) {
  return { x: snapSize(point.x, s.zoom), y: snapSize(point.y, s.zoom) };
}

function scaled(s, look) {
  return {
    file: look.file,
    under: look.under ?? null,
    size: look.size.map((v) => snapSize(v, s.zoom)),
    anchor: look.anchor.map((v) => snapSize(v, s.zoom)),
  };
}

function levelPicture(s, rel) {
  const known = s.pictures.get(rel);
  if (known !== undefined) return known;
  const path = s.levels.levelImage(rel, s.zoom);
  const gone = s.hold.underImage(rel, path, s.zoom, s.now);
  let picture = { file: modPath(path), under: null };
  if (gone !== null) {
    s.marks.push(s.hold.expiry(rel));
    picture = { file: modPath(path), under: modPath(s.levels.levelImage(gone.rel, gone.zoom)) };
  }
  s.pictures.set(rel, picture);
  return picture;
}

function spritePicture(s, dir, file) {
  return levelPicture(s, spriteRel(`${dir}/${file}`));
}

function layerUrls(look) {
  if (look.under === null) return [look.file];
  return [look.under, look.file];
}

function swept(s, actor, box) {
  const leg = actor.leg;
  if (!leg) return box;
  const [from, to] = [onWorld(s, leg.from), onWorld(s, leg.to)];
  const [dx, dy] = [from.x - to.x, from.y - to.y];
  return {
    left: box.left + Math.min(0, dx),
    top: box.top + Math.min(0, dy),
    width: (box.width ?? 0) + Math.abs(dx),
    height: (box.height ?? 0) + Math.abs(dy),
  };
}

function trailOf(s, actor, look) {
  const leg = actor.leg;
  if (!leg) return null;
  const from = onWorld(s, leg.from);
  return { left: from.x - look.anchor[0], top: from.y - look.anchor[1], start: leg.start };
}

function reachBox(box, pad) {
  return [
    box.left - pad,
    box.top - pad,
    box.left + (box.width ?? 0) + pad,
    box.top + (box.height ?? 0) + pad,
  ];
}

function boxEl(box) {
  return image(box.url).absolute().left(box.left).top(box.top).w(box.width).h(box.height);
}

function creatureLook(s, creature, resting = false) {
  const kind = s.kinds[creature.kind];
  if (!kind) return null;
  if (kind.id === null) return scaled(s, TRAINER_ART);
  const entry = s.manifest.species[kind.id];
  const box = (!resting && attackOf(creature, s.animated, kind.anims)) || entry;
  return scaled(s, {
    ...spritePicture(s, kind.id, spriteFile(creature, s.animated, kind.anims, s.now)),
    size: box.size,
    anchor: box.anchor,
  });
}

function trainerLook(s, trainer) {
  const sprite = trainerSprite(s.manifest, [...s.herd.trainers.keys()], trainer.key, s.trainerPick);
  if (sprite === null) return scaled(s, TRAINER_ART);
  const file = walking(trainer, s.now) ? `walk-${trainer.row}.webp` : `still-${trainer.row}.png`;
  return scaled(s, {
    ...spritePicture(s, sprite.folder, file),
    size: sprite.size,
    anchor: sprite.anchor,
  });
}

function followerLook(s, follower) {
  const entry = s.manifest.species[follower.species];
  if (!entry) return null;
  const walks = walking(follower, s.now);
  const still = s.reduced || (!walks && !(s.animated && s.windowActive));
  const pose = walks ? "walk" : "idle";
  const file = still ? `still-${follower.row}.png` : `${pose}-${follower.row}.webp`;
  return scaled(s, {
    ...spritePicture(s, follower.species, file),
    size: entry.size,
    anchor: entry.anchor,
  });
}

function pressed(s, handler) {
  return (_event, cx) => {
    s.on.finish(cx);
    cx.stop_propagation();
    if (s.on.dragged()) return;
    handler(cx);
  };
}

function claim(on) {
  return (_event, cx) => {
    on.claim();
    cx.stop_propagation();
  };
}

function shield(on, el) {
  return el.on_mouse_down("left", claim(on)).on_scroll_wheel((_event, cx) => cx.stop_propagation());
}

function icon(s, role, size) {
  if (!s.icons.has(`${role}.png`)) return null;
  const [width, height] = s.iconSizes[role] ?? [size, size];
  return image(spritePath("icons", `${role}.png`))
    .w(width)
    .h(height)
    .flex_none();
}

function frame(id, spec, size) {
  return div()
    .id(id)
    .absolute()
    .left(spec.left)
    .top(spec.top)
    .w(size[0])
    .h(size[1])
    .when(spec.policy !== null, (el) =>
      el.transition("left", spec.policy).transition("top", spec.policy)
    );
}

function covered(s, walker, spec, look) {
  const atEnd = s.reduced === true && !s.snap;
  const mark = `${spec.kind}-${spec.key}`;
  const cover = coverOf({
    grid: s.maps,
    actor: walker,
    mark,
    look,
    zoom: s.zoom,
    now: s.now,
    atEnd,
  });
  return { ...spec, ...cover };
}

function actor(id, spec, { layers, lift }) {
  const { width, height } = spec;
  return frame(id, spec, [width, height]).child(
    div()
      .absolute()
      .left(0)
      .top(-lift)
      .w(width)
      .h(height)
      .when(spec.springs, (el) => el.spring("top", MOTION.liftSpring))
      .children(layers)
  );
}

function springing(s, policy) {
  return policy !== null && !s.reduced;
}

function lifted(s, creature) {
  if (creature.held) return 0;
  if (s.now < creature.hopUntil) return snapSize(HOP_LIFT, s.zoom);
  return 0;
}

function hoverable(s, id, el) {
  s.seen.add(id);
  return el.on_hover((hovered, cx) => s.on.over(id, hovered, cx));
}

function pressing(s, ref) {
  return (event, cx) => {
    cx.stop_propagation();
    s.on.press(ref, event);
  };
}

function heart(s, left) {
  return pixelText(s, div(), HEART_TEXT)
    .absolute()
    .left(left)
    .top(-HEART_RISE)
    .text_color(s.t.blocked)
    .child("♥");
}

function speciesName(s, creature) {
  const kind = s.kinds[creature.kind];
  return kind.id === null ? PLACEHOLDER_NAME : s.manifest.species[kind.id].name;
}

function labelSpotAt(s, creature, look, now) {
  const point = onWorld(s, where(creature, now));
  return { x: point.x + s.offset.x - look.anchor[0], y: point.y + s.offset.y - look.anchor[1] };
}

function labelTrack(s, creature, look, { part, deps, placeAt }) {
  return trackOf({
    leg: creature.leg,
    part,
    now: s.now,
    deps: [deps, s.zoom, s.offset, s.metrics, look.size, look.anchor, reach(areaOf(s))],
    spotAt: (t) => labelSpotAt(s, creature, look, t),
    placeAt,
    motion: !s.snap && !s.reduced && !s.bare && !creature.held,
    fresh: s.resume,
    marks: s.marks,
  });
}

function stackLine(s, line, { skin, accent }) {
  const { tagLineH } = s.metrics;
  const spaced = s.fonts === null && line.role === "time";
  return pixelText(s, div(), s.metrics.text)
    .h(tagLineH)
    .line_height(`${tagLineH}px`)
    .truncate()
    .text_color(line.role === "name" && accent ? accent : tagInk(skin, line.role))
    .whitespace_nowrap()
    .when(line.role === "name", (el) => weighted(s, el))
    .child(spaced ? digitText(line.text) : plain(s, line.text));
}

function skinBox(status, width, height) {
  const folder = skinFolder(status);
  const centre = frameCentre(width, height);
  return div()
    .absolute()
    .left(0)
    .top(0)
    .w(width)
    .h(height)
    .child(
      div().absolute().left(centre.left).top(centre.top).w(centre.width).h(centre.height).bg(FILL)
    )
    .children(
      frameLayout(width, height).map((spot) =>
        div()
          .absolute()
          .left(spot.left)
          .top(spot.top)
          .w(spot.width)
          .h(spot.height)
          .overflow_hidden()
          .child(
            image(uiPath("windowskin", `${folder}/${spot.piece}.png`))
              .w(spot.native.width)
              .h(spot.native.height)
              .flex_none()
          )
      )
    );
}

function boxOf({ skin, status, place, height }) {
  if (skin === null) return skinBox(status, place.width, height);
  return framedTag(skin, place.width, height);
}

function tagFit(s, creature) {
  if (!s.size) return null;
  const detail = s.details.get(creature.helperKey);
  const area = areaOf(s);
  const skin = pickedSkin(s.frames, TAG);
  const insets = tagInsets(skin);
  const lines = tagLines({
    label: labelOf(creature, s.kinds),
    species: speciesName(s, creature),
    harness: creatureHarness(creature),
    model: detail?.model,
    effort: detail?.effort,
    project: detail?.project,
    touch: detail?.touch,
    started: detail?.started ?? 0,
    ended: detail?.ended ?? null,
    now: s.now,
    limit: tagChars(s.metrics, tagInsets(pickedSkin(s.frames, TAG))),
  });
  return { area, skin, insets, lines, chars: widest(lines) };
}

function tagPlacer(s, fit, look) {
  return (spot) =>
    placeTag({
      chars: fit.chars,
      lines: fit.lines.length,
      spot,
      size: look.size,
      view: reach(fit.area),
      top: fit.area.top,
      left: fit.area.left,
      metrics: s.metrics,
      insets: fit.insets,
    });
}

function tagSpec(s, creature, look, fit) {
  const { place, glide } = labelTrack(s, creature, look, {
    part: "stack",
    deps: [fit.chars, fit.lines.length, fit.insets],
    placeAt: tagPlacer(s, fit, look),
  });
  if (!place) return null;
  const accent = s.mixed
    ? teamColour(creatureHarness(creature), fit.skin === null ? FILL : tagFill(fit.skin))
    : null;
  return {
    ...(accent && { accent }),
    place,
    glide,
    skin: fit.skin,
    insets: fit.insets,
    height: tagHeight(fit.lines.length, s.metrics, fit.insets),
    status: creature.info.status,
    lines: fit.lines.map(({ role, text }) => ({ role, text })),
  };
}

function tagBody(s, spec) {
  const { place, height } = spec;
  return [
    boxOf(spec),
    v_flex()
      .absolute()
      .left(0)
      .top(0)
      .w(place.width)
      .h(height)
      .pl(spec.insets.left + FRAME_PAD_X)
      .pr(spec.insets.right + FRAME_PAD_X)
      .pt(spec.insets.top + FRAME_PAD_Y)
      .pb(spec.insets.bottom + FRAME_PAD_Y)
      .children(spec.lines.map((line) => stackLine(s, line, spec))),
  ];
}

function tagSig(s, spec) {
  const { place, height, status, skin, lines } = spec;
  const { metrics, fonts } = s;
  const text = lines.map(({ role, text: line }) => `${role}:${line}`).join("\n");
  return [
    place.width,
    height,
    status,
    skin?.id,
    fonts?.pixel,
    metrics.text,
    metrics.tagLineH,
    text,
    ...(spec.accent ? [spec.accent] : []),
  ].join("|");
}

function retainedTag(s, spec, key) {
  const held = s.tagViews.draw(key, tagSig(s, spec), () => tagBody(s, spec));
  if (held === null) return tagBody(s, spec);
  return held;
}

function tagEl(s, spec, key, body) {
  const { place, height } = spec;
  return div()
    .id(scopedId(s.scope, "stack", key))
    .absolute()
    .left(place.left)
    .top(place.top)
    .w(place.width)
    .h(height)
    .when(spec.glide !== null, (el) =>
      el.transition("left", spec.glide).transition("top", spec.glide)
    )
    .children(body);
}

export function speechBody(s, width, height, lines) {
  const { bubbleLineH } = s.metrics;
  return speechSkin(
    v_flex()
      .absolute()
      .left(0)
      .top(0)
      .w(width)
      .h(height)
      .overflow_hidden()
      .px(BUBBLE_PAD_X)
      .py(BUBBLE_PAD_Y)
  ).children(
    lines.map((line) =>
      pixelText(s, div(), s.metrics.text)
        .h(bubbleLineH)
        .line_height(`${bubbleLineH}px`)
        .text_color(SPEECH.ink)
        .whitespace_nowrap()
        .child(plain(s, line))
    )
  );
}

function speechSpec(s, { found, lines, placeAt, look, creature, deps }) {
  const { place, glide } = labelTrack(s, creature, look, { part: "note", deps, placeAt });
  if (!place) return null;
  return { place, glide, lines, opacity: bubbleOpacity(found, s.now) };
}

function noteEl(s, spec, key) {
  const { place } = spec;
  return div()
    .id(scopedId(s.scope, "speech", key))
    .absolute()
    .left(place.left)
    .top(place.top)
    .w(place.width)
    .h(place.height)
    .opacity(spec.opacity)
    .transition("opacity", { duration: BUBBLE_FADE_MS, easing: "ease-out" })
    .when(spec.glide !== null, (el) =>
      el.transition("left", spec.glide).transition("top", spec.glide)
    )
    .child(speechBody(s, place.width, place.height, spec.lines))
    .child(speechTail(place));
}

function liftOf(s, fit, look, spot) {
  const stack = fit === null ? null : tagPlacer(s, fit, look)(spot);
  if (stack === null) return { above: 0, below: 0 };
  const lifted = tagHeight(fit.lines.length, s.metrics, fit.insets) + TAG_GAP;
  return { above: stack.below ? 0 : lifted, below: stack.below ? lifted : 0 };
}

function speech(s, creature, look, fit) {
  const found = bubbleOf(s.bubbles, creature.id);
  if (!found || !s.size) return null;
  const lines = wrapText(found.text);
  const area = areaOf(s);
  const placeAt = (spot) =>
    placeBubble({
      lines,
      lift: liftOf(s, fit, look, spot),
      spot,
      size: look.size,
      view: reach(area),
      top: area.top,
      left: area.left,
      metrics: s.metrics,
    });
  const deps = [
    lines.length,
    Math.max(0, ...lines.map((line) => line.length)),
    fit?.lines.length,
    fit?.insets,
  ];
  return speechSpec(s, { found, lines, placeAt, look, creature, deps });
}

function tappable(s, key, role, el) {
  const tapped = hoverable(s, `${role}:${key}`, el)
    .on_mouse_down("left", pressing(s, key))
    .on_click(pressed(s, (cx) => s.on.tap(key, cx)));
  return withMenu(s, { kind: "helper", key }, tapped);
}

function labelSpec(s, creature) {
  const look = creatureLook(s, creature, true);
  if (!look || !s.tags) return null;
  const fit = showsTag(creature, campRect(s.maps)) ? tagFit(s, creature) : null;
  const stack = fit === null ? null : tagSpec(s, creature, look, fit);
  const note = speech(s, creature, look, fit);
  const pos = onWorld(s, at(s, creature));
  const policy = actorPolicy(s, creature);
  const spec = {
    key: creature.id,
    left: pos.x - look.anchor[0],
    top: pos.y - look.anchor[1],
    policy,
    legEnd: legEnd(creature, policy),
    trail: trailOf(s, creature, look),
    opacity: creature.opacity,
    stack,
    note,
  };
  return { ...spec, reach: reachBox(swept(s, creature, spec), REACH.label) };
}

function labelEl(s, spec, decorate) {
  return frame(scopedId(s.scope, "labels", spec.key), spec, [0, 0])
    .opacity(spec.opacity)
    .transition("opacity", { duration: FADE_MS, easing: "ease-out" })
    .when(spec.stack !== null, (el) =>
      el.child(
        decorate.stack(tagEl(s, spec.stack, spec.key, decorate.body(s, spec.stack, spec.key)), spec)
      )
    )
    .when(spec.note !== null, (el) =>
      el.child(decorate.note(noteEl(s, spec.note, spec.key), spec))
    );
}

function creatureSpec(s, creature) {
  const look = creatureLook(s, creature);
  if (!look) return null;
  const pos = onWorld(s, at(s, creature));
  const policy = actorPolicy(s, creature);
  const spec = {
    kind: "creature",
    y: where(creature, s.now).y,
    key: creature.id,
    left: pos.x - look.anchor[0],
    top: pos.y - look.anchor[1],
    width: look.size[0],
    height: look.size[1],
    lift: lifted(s, creature),
    hop: snapSize(HOP_LIFT, s.zoom),
    policy,
    springs: springing(s, policy),
    legEnd: legEnd(creature, policy),
    layers: layerUrls(look),
    opacity: creature.opacity,
    trail: trailOf(s, creature, look),
    heart: s.now < creature.petUntil ? snap(look.size[0] / 2 - 8) : null,
  };
  const reach = reachBox(swept(s, creature, spec), REACH.creature);
  return covered(s, creature, { ...spec, reach }, look);
}

function creatureEl(s, spec, decorate) {
  const el = actor(scopedId(s.scope, "creature", spec.key), spec, decorate.layers(spec))
    .opacity(spec.opacity)
    .transition("opacity", { duration: FADE_MS, easing: "ease-out" })
    .when(spec.heart !== null, (node) => node.child(heart(s, spec.heart)));
  return decorate.creature(el, spec);
}

function markBox(left) {
  return div()
    .absolute()
    .left(left)
    .top(-MARK - 4)
    .w(MARK)
    .h(MARK);
}

function glyphText(s, glyph) {
  if (s.fonts !== null && OFF_FONT.has(glyph)) {
    return div()
      .text_size(MARK_TEXT)
      .when(typeof s.fonts.body === "string", (el) => el.font_family(s.fonts.body));
  }
  return weighted(s, pixelText(s, div(), MARK_TEXT));
}

function badgeSpec(s, trainer, look) {
  const left = snap((look.size[0] - MARK) / 2);
  const glyph = GLYPHS[trainer.status];
  if (glyph)
    return {
      left,
      talk: false,
      status: trainer.status,
      glyph,
      icon: s.icons.has(`${trainer.status}.png`),
    };
  if (!talking(s, trainer)) return null;
  return { left, talk: true, status: trainer.status, glyph: TALK_GLYPH, icon: false };
}

function badgeEl(s, badge) {
  if (badge.talk) {
    return pulsing(markBox(badge.left), PULSE, { reduced: s.reduced }).child(
      glyphText(s, TALK_GLYPH).w(MARK).text_center().text_color(s.t.accent).child(TALK_GLYPH)
    );
  }
  const content = badge.icon
    ? image(spritePath("icons", `${badge.status}.png`))
        .w(MARK)
        .h(MARK)
    : glyphText(s, badge.glyph).text_color(s.t[badge.status]).child(badge.glyph);
  return markBox(badge.left)
    .when(badge.status === "blocked", (el) => pulsing(el, PULSE, { reduced: s.reduced }))
    .child(content);
}

function trainerTap(s, trainer, role, el) {
  return el
    .on_mouse_down("left", claim(s.on))
    .when(trainer.focusable, (node) =>
      withMenu(
        s,
        { kind: "trainer", key: trainer.key },
        hoverable(s, `${role}:${trainer.key}`, node).on_click(
          pressed(s, (cx) => s.on.lead(trainer.key, cx))
        )
      )
    );
}

const PRESSED_AT = new WeakMap();

function followerTap(s, spec, el) {
  if (!spec.focusable) return el;
  const target = { kind: "trainer", key: spec.lead };
  const tapped = withMenu(s, target, hoverable(s, `follower:${spec.lead}`, el))
    .on_mouse_down("left", (event, cx) => {
      PRESSED_AT.set(s.on, event.position);
      claim(s.on)(event, cx);
    })
    .on_click(pressed(s, (cx) => s.on.menu?.(target, PRESSED_AT.get(s.on), cx)));
  return tapped;
}

function talking(s, trainer) {
  const found = talkOf(s.says, trainer.key, s.now);
  return found !== null && bubbleOpacity(found, s.now) === 1;
}

function portraitOf(s, keys, key) {
  const found = trainerPortrait(s.manifest, keys, key, s.trainerPick);
  if (found === null)
    return {
      url: TRAINER_ART.file,
      size: TRAINER_ART.size.map((v) => v * FALLBACK_PORTRAIT_SCALE),
    };
  return { url: spriteOf(found.file), size: found.size };
}

function dialogView(s, area) {
  return { width: area.left + area.width, height: s.size.height };
}

export function portraitRect(s) {
  if (!s.size) return null;
  const keys = [...s.herd.trainers.keys()];
  const speaker = lastSpeaker(s.says, keys);
  if (speaker === null || !s.herd.trainers.has(speaker)) return null;
  const area = areaOf(s);
  const { portrait } = placeDialog({
    text: "",
    view: dialogView(s, area),
    left: area.left,
    top: area.top,
    portrait: portraitOf(s, keys, speaker).size,
  });
  return portrait;
}

export function dialog(s) {
  const keys = [...s.herd.trainers.keys()];
  const speaker = lastSpeaker(s.says, keys);
  const trainer = speaker === null ? undefined : s.herd.trainers.get(speaker);
  if (trainer === undefined) return [];
  const talk = newestTalk(s.says, keys, s.now);
  const text =
    talk === null
      ? ""
      : sayLine(
          talk.found.say,
          speciesOfKind(s.kinds, s.manifest, talk.found.say.type, talk.found.say.harness)
        );
  const art = portraitOf(s, keys, speaker);
  const area = areaOf(s);
  const { portrait, box, lines } = placeDialog({
    text,
    view: dialogView(s, area),
    left: area.left,
    top: area.top,
    portrait: art.size,
    metrics: s.metrics,
  });
  const shown = talk !== null && lines.length > 0 && bubbleOpacity(talk.found, s.now) === 1;
  const glide = s.reduced ? INSTANT : MOTION.dialogGlide;
  const face = div()
    .id(scopedId(s.scope, "portrait", "face"))
    .absolute()
    .left(portrait.left)
    .top(portrait.top)
    .w(portrait.width)
    .h(portrait.height)
    .child(image(art.url).w(portrait.width).h(portrait.height));
  const slide = div()
    .id(scopedId(s.scope, "speech", "slide"))
    .absolute()
    .top(0)
    .w(s.size.width)
    .h(s.size.height)
    .left(shown ? 0 : -BOX_SHIFT)
    .opacity(shown ? 1 : 0)
    .transition("left", glide)
    .transition("opacity", glide);
  if (lines.length === 0) return [trainerTap(s, trainer, "portrait", face), slide];
  const words = div()
    .id(scopedId(s.scope, "speech", "box"))
    .absolute()
    .left(box.left)
    .top(box.top)
    .w(box.width)
    .h(box.height)
    .child(speechBody(s, box.width, box.height, lines))
    .when(box.tail !== null, (el) => el.child(sideTail(box.tail)));
  const spoken = shown ? trainerTap(s, trainer, "speech", words) : words;
  return [trainerTap(s, trainer, "portrait", face), slide.child(spoken)];
}

function trainerSpec(s, trainer) {
  const look = trainerLook(s, trainer);
  const pos = onWorld(s, at(s, trainer));
  const policy = actorPolicy(s, trainer);
  const accent = s.mixed ? teamColour(trainerHarness(s.herd, trainer), s.t.surface) : null;
  const spec = {
    ...(accent && { accent }),
    kind: "trainer",
    y: footY(trainer, s.now),
    key: trainer.key,
    focusable: trainer.focusable === true,
    name: trainer.name,
    left: pos.x - look.anchor[0],
    top: pos.y - look.anchor[1],
    width: look.size[0],
    height: look.size[1],
    lift: 0,
    hop: 0,
    policy,
    springs: springing(s, policy),
    legEnd: legEnd(trainer, policy),
    layers: layerUrls(look),
    badge: badgeSpec(s, trainer, look),
    nameLeft: look.size[0] + NAME_GAP,
    nameTop: snap(look.size[1] / 2 - 9),
    trail: trailOf(s, trainer, look),
  };
  const reach = reachBox(swept(s, trainer, spec), REACH.trainer);
  return covered(s, trainer, { ...spec, reach }, look);
}

function trainerEl(s, spec, decorate) {
  const { t } = s;
  const badge = spec.badge === null ? null : badgeEl(s, spec.badge);
  const el = actor(scopedId(s.scope, "trainer", spec.key), spec, decorate.layers(spec))
    .when(badge !== null, (node) => node.child(badge))
    .child(
      h_flex()
        .absolute()
        .left(spec.nameLeft)
        .top(spec.nameTop)
        .w(NAME_W)
        .child(
          pixelText(s, div(), NAME_TEXT)
            .px(5)
            .py(1)
            .rounded(4)
            .bg(t.surface)
            .border(1)
            .border_color(spec.accent ?? t.border)
            .truncate()
            .whitespace_nowrap()
            .text_color(spec.accent ?? t.muted)
            .child(plain(s, spec.name))
        )
    );
  return decorate.trainer(el, spec);
}

function followerSpec(s, follower) {
  if (follower.hidden) return null;
  const look = followerLook(s, follower);
  if (look === null) return null;
  const pos = onWorld(s, at(s, follower));
  const policy = actorPolicy(s, follower);
  const spec = {
    kind: "follower",
    y: footY(follower, s.now),
    key: follower.id,
    lead: follower.lead,
    focusable: s.herd.trainers.get(follower.lead)?.focusable === true,
    left: pos.x - look.anchor[0],
    top: pos.y - look.anchor[1],
    width: look.size[0],
    height: look.size[1],
    lift: 0,
    hop: 0,
    policy,
    springs: springing(s, policy),
    legEnd: legEnd(follower, policy),
    layers: layerUrls(look),
    trail: trailOf(s, follower, look),
  };
  const reach = reachBox(swept(s, follower, spec), REACH.creature);
  return covered(s, follower, { ...spec, reach }, look);
}

function followerEl(s, spec, decorate) {
  const el = actor(scopedId(s.scope, "follower", spec.key), spec, decorate.layers(spec));
  return decorate.follower(el, spec);
}

function fieldSize(s) {
  const { width, height } = fieldBox(
    s.zoom,
    0,
    0,
    s.maps.cols * s.maps.tile,
    s.maps.rows * s.maps.tile
  );
  return { width, height };
}

function layerBox(s, chunk) {
  if (chunk.w === null) return { left: 0, top: 0, ...fieldSize(s) };
  return fieldBox(s.zoom, chunk.x, chunk.y, chunk.w, chunk.h);
}

function layerBoxes(s, file) {
  const rel = fieldRel(file);
  const chunks = s.levels.levelMap(rel, s.zoom, s.viewRect);
  const under = s.hold.under(rel, chunks, s.zoom, s.now);
  return [...under, ...chunks].map((chunk) => ({
    url: modPath(chunk.path),
    ...layerBox(s, chunk),
  }));
}

function fieldEl(s, stage) {
  const base = div().absolute().left(0).top(0).w(stage.width).h(stage.height);
  if (stage.bare) return base.bg(s.t.surface);
  return base.children(stage.field.map(boxEl));
}

function waterList(s) {
  if (!s.fx) return [];
  return waterBoxes(s.water, s.maps.tile, s.zoom).map((box) => ({
    url: fieldPath(box.file),
    left: box.left,
    top: box.top,
    width: box.width,
    height: box.height,
  }));
}

function campPicture(s, file) {
  return levelPicture(s, fieldRel(file));
}

function pictureBoxes(picture, box) {
  if (picture.under === null) return [{ url: picture.file, ...box }];
  return [
    { url: picture.under, ...box },
    { url: picture.file, ...box },
  ];
}

function imageItem(y, box) {
  return { kind: "image", y, ...box, reach: reachBox(box, 0) };
}

function campImage(s, rect, piece) {
  return pictureBoxes(
    campPicture(s, piece.file),
    fieldBox(s.zoom, rect.x + piece.x, rect.y + piece.y, piece.w, piece.h)
  );
}

function fxItem(s, rect, piece, index) {
  const boxes = campImage(s, rect, { ...piece, file: s.fx ? piece.file : piece.still });
  const [first] = boxes;
  return {
    kind: "fx",
    key: `fx${index}`,
    y: rect.y + piece.base,
    left: first.left,
    top: first.top,
    width: first.width,
    height: first.height,
    layers: boxes.map((box) => box.url),
    reach: reachBox(first, 0),
  };
}

function campGround(s) {
  if (!s.camp) return [];
  const rect = campRect(s.maps);
  const picture = campPicture(s, s.camp.ground);
  return pictureBoxes(picture, fieldBox(s.zoom, rect.x, rect.y, rect.w, rect.h));
}

function campStanding(s) {
  if (!s.camp) return [];
  const rect = campRect(s.maps);
  const { kit } = s.camp;
  const dressed = (piece) => ({ ...piece, file: piece.variants?.[s.camp.name] ?? piece.file });
  const standing = (piece, build) => build(piece).map((box) => imageItem(rect.y + piece.base, box));
  return [
    ...kit.bodies.flatMap((piece) => standing(piece, (one) => campImage(s, rect, dressed(one)))),
    ...kit.caps.flatMap((piece) => standing(piece, (one) => campImage(s, rect, dressed(one)))),
    ...(kit.fx ?? []).map((piece, index) => fxItem(s, rect, piece, index)),
  ];
}

function shelterItems(s) {
  const spot = s.shelter;
  if (!spot) return [];
  const tile = s.maps.tile;
  const box = fieldBox(s.zoom, spot.col * tile + spot.x, spot.row * tile + spot.y, spot.w, spot.h);
  return pictureBoxes(campPicture(s, spot.file), box).map((one) =>
    imageItem(frontOf(spot, tile), one)
  );
}

function overEl(s, stage) {
  return div()
    .absolute()
    .left(0)
    .top(0)
    .w(stage.width)
    .h(stage.height)
    .children(stage.over.map(boxEl));
}

function buttonLabel(s, label, symbol) {
  if (symbol) return symbolText(s, div()).text_color(s.t.foreground).child(label);
  return weighted(s, pixelText(s, div(), BUTTON_TEXT))
    .text_color(s.t.foreground)
    .child(label);
}

function button(
  s,
  id,
  label,
  onClick,
  { glyph = null, hint = null, off = false, symbol = false } = {}
) {
  const { t } = s;
  return h_flex()
    .id(id)
    .px(8)
    .py(3)
    .gap(4)
    .items_center()
    .rounded(6)
    .border(1)
    .border_color(t.border)
    .opacity(off ? 0.4 : 1)
    .when(!off, (el) => hoverable(s, id, el).hover((node) => node.bg(t.hover)))
    .on_click((_event, cx) => {
      if (!off) onClick(cx);
    })
    .when(glyph !== null, (el) => el.child(glyph))
    .child(buttonLabel(s, label, symbol))
    .when(hint !== null, (el) =>
      el.child(pixelText(s, div(), BUTTON_TEXT).text_color(t.dim).child(hint))
    );
}

export function backdropOf(s, stage = stageOf(s)) {
  const edge = s.size ? s.size.width : 0;
  const reaches = (item) => item.reach[2] + stage.x > edge;
  const { beyond, ...rest } = stage;
  const ordered = (item) => ({ ...item, y: undefined });
  return {
    ...rest,
    actors: stage.actors.filter(reaches).map(ordered),
    labels: beyond.filter(reaches),
  };
}

const drawnPlain = (spec) => ({ layers: layerImages(spec), lift: spec.lift });

function pickOf(s, spec) {
  if (spec.kind === "follower") {
    const follower = s.herd.followers.get(spec.key);
    return (now) => layerUrls(followerLook({ ...s, now, pictures: new Map() }, follower));
  }
  if (spec.kind === "trainer") {
    const trainer = s.herd.trainers.get(spec.key);
    return (now) => layerUrls(trainerLook({ ...s, now, pictures: new Map() }, trainer));
  }
  const creature = s.herd.creatures.get(spec.key);
  return (now) => layerUrls(creatureLook({ ...s, now, pictures: new Map() }, creature));
}

function retained(s, spec) {
  const held = s.walkers.draw(spec, spec.kind === "fx" ? null : pickOf(s, spec));
  if (held === null) return drawnPlain(spec);
  return { layers: held, lift: 0 };
}

const PASSIVE = Object.freeze({
  layers: drawnPlain,
  creature: (el) => el,
  trainer: (el) => el,
  follower: (el) => el,
  stack: (el) => el,
  body: tagBody,
  note: (el) => el,
});

function interactions(s) {
  return {
    layers: (spec) => retained(s, spec),
    creature: (el, spec) => tappable(s, spec.key, "creature", el),
    trainer: (el, spec) => trainerTap(s, spec, "trainer", el),
    follower: (el, spec) => followerTap(s, spec, el),
    stack: (el, spec) => tappable(s, spec.key, "stack", el),
    body: retainedTag,
    note: (el, spec) => tappable(s, spec.key, "speech", el),
  };
}

function fxEl(s, item, decorate) {
  return div()
    .id(scopedId(s.scope, "fx", item.key))
    .absolute()
    .left(item.left)
    .top(item.top)
    .w(item.width)
    .h(item.height)
    .children(decorate.layers(item).layers);
}

function actorEl(s, item, decorate) {
  if (item.kind === "image") return boxEl(item);
  if (item.kind === "fx") return fxEl(s, item, decorate);
  if (item.kind === "trainer") return trainerEl(s, item, decorate);
  if (item.kind === "follower") return followerEl(s, item, decorate);
  return creatureEl(s, item, decorate);
}

export function stageTree(s, stage, decorate = PASSIVE) {
  return [
    fieldEl(s, stage),
    ...stage.water.map(boxEl),
    ...stage.ground.map(boxEl),
    ...stage.actors.map((item) => actorEl(s, item, decorate)),
    ...(stage.over === null ? [] : [overEl(s, stage)]),
    ...stage.labels.map((label) => labelEl(s, label, decorate)),
  ];
}

function actorSpecs(s) {
  const actors = [];
  const themed = { ...s, mixed: mixedTeams(s.herd) };
  for (const creature of s.herd.creatures.values()) {
    const spec = creatureSpec(s, creature);
    if (spec) actors.push(spec);
  }
  for (const follower of s.herd.followers.values()) {
    const spec = followerSpec(s, follower);
    if (spec) actors.push(spec);
  }
  for (const trainer of s.herd.trainers.values()) actors.push(trainerSpec(themed, trainer));
  actors.push(...shelterItems(s));
  actors.push(...campStanding(s));
  return actors.sort((a, b) => a.y - b.y);
}

const hasText = (label) => label !== null && (label.stack !== null || label.note !== null);

function labelSpecs(base) {
  const s = { ...base, mixed: mixedTeams(base.herd) };
  const creatures = [...s.herd.creatures.values()];
  const own = creatures.map((creature) => labelSpec(s, creature));
  const labels = own.filter((label) => label !== null);
  if (!s.dockSpan) return { labels, beyond: [] };
  const area = areaOf(s);
  const wide = { ...s, area: { ...area, width: area.width + s.dockSpan } };
  const beyond = creatures
    .filter((_creature, at) => !hasText(own[at]))
    .map((creature) => labelSpec(wide, creature))
    .filter(hasText);
  return { labels, beyond };
}

export function stageOf(s) {
  const { width, height } = fieldSize(s);
  const { labels, beyond } = labelSpecs(s);
  return {
    x: s.offset.x,
    y: s.offset.y,
    width,
    height,
    policy: cameraPolicy(s),
    bare: !s.fieldFile,
    field: s.fieldFile ? layerBoxes(s, s.fieldFile) : [],
    water: waterList(s),
    ground: campGround(s),
    actors: actorSpecs(s),
    over: s.overFile ? layerBoxes(s, s.overFile) : null,
    labels,
    beyond,
    paint: { zoom: s.zoom, reduced: s.reduced === true, fonts: s.fonts, metrics: s.metrics },
  };
}

export function world(s, stage = stageOf(s), extras = []) {
  return div()
    .id(scopedId(s.scope, "world", "field"))
    .absolute()
    .left(stage.x)
    .top(stage.y)
    .w(stage.width)
    .h(stage.height)
    .when(stage.policy !== null, (el) =>
      el.transition("left", stage.policy).transition("top", stage.policy)
    )
    .on_click((_event, cx) => {
      if (!s.on.dragged()) s.on.dismiss(cx);
    })
    .children([...stageTree(s, stage, interactions(s)), ...extras]);
}

function thumb(s, creature) {
  const kind = s.kinds[creature.kind];
  const mascot = mascotIdOf(harnessOf(creatureHarness(creature)));
  const data = thumbOf(s.manifest, kind.id) ?? {
    file: mascotPicture(mascot, "large").path,
    ...KRABBY_THUMB,
  };
  return image(data.file).w(data.width).h(data.height).flex_none();
}

function cardLines(s, creature) {
  const { t } = s;
  const { info } = creature;
  const line = (color, text) =>
    pixelText(s, div(), CARD_LINE_TEXT).text_color(color).child(plain(s, text));
  if (!info) return [line(t.muted, creature.sleeping ? "Sleeping in camp" : "Resting in camp")];
  const status = info.time ? `${info.status} · ${info.time}` : info.status;
  return [
    line(t.foreground, info.text || "No task reported"),
    line(t[info.status] ?? t.muted, status),
  ];
}

function cardPolicy(s, creature) {
  if (s.bare) return null;
  if (s.move) return cameraPolicy(s);
  return actorPolicy(s, creature) ?? INSTANT;
}

export function card(s, creature) {
  const { t } = s;
  const look = creatureLook(s, creature, true);
  const info = creature.info;
  const species = speciesName(s, creature);
  const spot = onWorld(s, at(s, creature));
  const area = areaOf(s);
  const areaRight = area.left + area.width;
  const right = spot.x + s.offset.x - look.anchor[0] + look.size[0] + CARD_GAP;
  const flip = right + CARD_W > areaRight;
  const beside = flip ? spot.x + s.offset.x - look.anchor[0] - CARD_GAP - CARD_W : right;
  const left = Math.min(
    Math.max(beside, area.left + CARD_GAP),
    Math.max(area.left + CARD_GAP, areaRight - CARD_W - CARD_GAP)
  );
  const top = Math.min(
    Math.max(spot.y + s.offset.y - look.anchor[1], area.top + CARD_GAP),
    Math.max(area.top, area.top + area.height - CARD_H - CARD_GAP)
  );
  const peek = info?.terminal ?? null;
  const following = s.camera.follow === creature.id;
  const policy = cardPolicy(s, creature);
  return shield(s.on, v_flex())
    .id(scopedId(s.scope, "card", "detail"))
    .absolute()
    .left(left)
    .top(top)
    .w(CARD_W)
    .p(10)
    .gap(8)
    .bg(t.surface)
    .border(1)
    .border_color(t.border)
    .rounded(10)
    .shadow_md()
    .when(policy !== null, (el) => el.transition("left", policy).transition("top", policy))
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .child(thumb(s, creature))
        .child(
          v_flex()
            .flex_1()
            .child(
              weighted(s, pixelText(s, div(), CARD_TITLE_TEXT))
                .text_color(t.foreground)
                .child(plain(s, labelOf(creature, s.kinds)))
            )
            .child(pixelText(s, div(), CARD_SUB_TEXT).text_color(t.muted).child(plain(s, species)))
        )
        .child(button(s, "pokecode-card-close", "✕", (cx) => s.on.dismiss(cx), { symbol: true }))
    )
    .child(v_flex().gap(3).children(cardLines(s, creature)))
    .when(peek !== null || info !== null, (el) =>
      el.child(
        h_flex()
          .gap(6)
          .when(info !== null, (row) =>
            row.child(
              button(
                s,
                "pokecode-card-follow",
                following ? "Unfollow" : "Follow",
                (cx) => (following ? s.on.unfollow(cx) : s.on.follow(creature.id, cx)),
                {
                  glyph: icon(s, "follow", ICON),
                }
              )
            )
          )
          .when(peek !== null, (row) =>
            row.child(button(s, "pokecode-card-peek", "Peek", () => s.on.peek(peek)))
          )
      )
    );
}
