export const FRAME = 10;
export const FRAME_REACH = 4;
export const EDGE_LONG = 640;
export const BLEED = 1;
export const FRAME_PAD_X = 3;
export const FRAME_PAD_Y = 1;
export const FILL = "#f8f8f8";
export const SPEECH = {
  fill: "#ffffff",
  ink: "#000000",
  radius: 6,
  well: "#eeeeee",
  muted: "#4d4d4d",
};
export const SKIN_BY_STATUS = { working: "working", done: "done" };
export const DEFAULT_SKIN = "done";
export const INK = {
  name: "#383030",
  species: "#706870",
  model: "#706870",
  project: "#706870",
  file: "#383030",
  time: "#383030",
};

export function skinFolder(status) {
  return SKIN_BY_STATUS[status] ?? DEFAULT_SKIN;
}

export function frameCentre(width, height) {
  const inset = FRAME - BLEED;
  return {
    left: inset,
    top: inset,
    width: Math.max(0, width - 2 * inset),
    height: Math.max(0, height - 2 * inset),
  };
}

export function frameLayout(width, height) {
  const across = Math.max(0, width - 2 * FRAME) + 2 * BLEED;
  const lowTop = height - FRAME - FRAME_REACH;
  const down = Math.max(0, lowTop - FRAME) + 2 * BLEED;
  const farLeft = width - FRAME;
  const flat = { width: EDGE_LONG, height: FRAME };
  const tall = { width: FRAME, height: EDGE_LONG };
  const corner = { width: FRAME, height: FRAME };
  const low = { width: FRAME, height: FRAME + FRAME_REACH };
  return [
    { piece: "t", left: FRAME - BLEED, top: 0, width: across, height: FRAME, native: flat },
    {
      piece: "b",
      left: FRAME - BLEED,
      top: height - FRAME,
      width: across,
      height: FRAME,
      native: flat,
    },
    { piece: "l", left: 0, top: FRAME - BLEED, width: FRAME, height: down, native: tall },
    { piece: "r", left: farLeft, top: FRAME - BLEED, width: FRAME, height: down, native: tall },
    { piece: "tl", left: 0, top: 0, ...corner, native: corner },
    { piece: "tr", left: farLeft, top: 0, ...corner, native: corner },
    { piece: "bl", left: 0, top: lowTop, ...low, native: low },
    { piece: "br", left: farLeft, top: lowTop, ...low, native: low },
  ];
}
