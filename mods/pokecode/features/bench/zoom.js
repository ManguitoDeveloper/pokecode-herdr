const MIN_ZOOM = 0.25;
const MAX_ZOOM = 8;
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 2, 3, 4, 6, 8];
export const PIXEL_FACTORS = [2, 3, 4, 6, 8];
const PIXEL_MAX_SIDE = 1024;

const WHEEL_SENSITIVITY = 0.0015;
const WHEEL_LIMIT = 2;

function positive(value) {
  return Number.isFinite(value) && value > 0;
}

function constrainAxis(offset, scaled, available) {
  if (scaled <= available) return Math.round((available - scaled) / 2);
  return Math.round(Math.min(0, Math.max(available - scaled, offset)));
}

/** @public */
export function clampZoom(zoom) {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** @public */
export function fitZoom(view, image) {
  if (
    !positive(view?.width) ||
    !positive(view?.height) ||
    !positive(image?.width) ||
    !positive(image?.height)
  )
    return 1;
  return Math.min(1, view.width / image.width, view.height / image.height);
}

export function constrain(state, view) {
  return {
    ...state,
    x: constrainAxis(state.x, state.width * state.zoom, view.width),
    y: constrainAxis(state.y, state.height * state.zoom, view.height),
  };
}

/** @public */
export function centred(view, image, zoom) {
  return constrain({ zoom, x: 0, y: 0, width: image.width, height: image.height }, view);
}

export function fitState(view, image) {
  return centred(view, image, fitZoom(view, image));
}

export function actualState(view, image) {
  return centred(view, image, 1);
}

export function zoomAround(state, factor, point, view) {
  const zoom = clampZoom(state.zoom * factor);
  const ratio = zoom / state.zoom;
  return constrain(
    {
      ...state,
      zoom,
      x: point.x - (point.x - state.x) * ratio,
      y: point.y - (point.y - state.y) * ratio,
    },
    view
  );
}

export function zoomTo(state, zoom, view) {
  const centre = { x: view.width / 2, y: view.height / 2 };
  return zoomAround(state, clampZoom(zoom) / state.zoom, centre, view);
}

export function panBy(state, dx, dy, view) {
  return constrain({ ...state, x: state.x + dx, y: state.y + dy }, view);
}

export function stepZoom(zoom, direction) {
  if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom + 1e-9) ?? zoom;
  return [...ZOOM_STEPS].reverse().find((step) => step < zoom - 1e-9) ?? zoom;
}

export function wheelFactor(deltaY) {
  if (!Number.isFinite(deltaY)) return 1;
  const factor = Math.exp(-deltaY * WHEEL_SENSITIVITY);
  return Math.min(WHEEL_LIMIT, Math.max(1 / WHEEL_LIMIT, factor));
}

export function pinchFactor(previous, current) {
  if (!positive(previous) || !positive(current)) return 1;
  return current / previous;
}

export function pixelFactor(zoom, image) {
  if (image && Math.max(image.width, image.height) > PIXEL_MAX_SIDE) return null;
  const fits = PIXEL_FACTORS.filter((factor) => factor <= zoom + 1e-9);
  if (fits.length === 0) return null;
  return fits[fits.length - 1];
}

export function frame(state) {
  return {
    left: state.x,
    top: state.y,
    width: Math.round(state.width * state.zoom),
    height: Math.round(state.height * state.zoom),
  };
}
