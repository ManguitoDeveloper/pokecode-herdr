import { footerMode } from "../controllers/mode.js";

const BANNER_ROW = /Claude Code v\d/;
const LOGO_GLYPHS = /^[\s▐▝▘▛▜█▀▌▖▗▞▚]+/;
const MODEL_ROW = /^(.{1,40}?)(?: with (low|medium|high|xhigh|max) effort)?(?: · .+)?$/;
const ROW_MARKS = / · | effort/;

export const faceKey = (address) => `screen:${address}`;

function bannerOf(row) {
  const text = String(row ?? "")
    .replace(LOGO_GLYPHS, "")
    .trim();
  if (!ROW_MARKS.test(text)) return null;
  const match = MODEL_ROW.exec(text);
  if (match === null) return null;
  return { modelName: match[1], effort: match[2] ?? null };
}

export function faceOf(screen) {
  const rows = String(screen ?? "").split("\n");
  const at = rows.findIndex((row) => BANNER_ROW.test(row));
  const banner = at === -1 ? null : bannerOf(rows[at + 1]);
  return {
    modelName: banner?.modelName ?? null,
    effort: banner?.effort ?? null,
    mode: footerMode(screen),
  };
}

export function sessionWithFace(logged, face) {
  if (!logged && !face) return null;
  return {
    model: logged?.model ?? null,
    modelName: face?.modelName ?? null,
    effort: logged?.effort ?? face?.effort ?? null,
    mode: face?.mode ?? logged?.mode ?? null,
    branch: logged?.branch ?? null,
  };
}
