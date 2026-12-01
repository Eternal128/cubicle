// Zooming and panning the office: the maths, kept pure so it's unit-tested.
// A view is a scale and an offset applied to the whole office drawing.

export interface View {
  scale: number;
  x: number;
  y: number;
}

export const FIT: View = { scale: 1, x: 0, y: 0 };
export const MIN_SCALE = 1;
export const MAX_SCALE = 4;

/** Keeps the scale in range and the office from being dragged out of sight. */
export function clampView(view: View, width: number, height: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale));
  // At scale s the drawing is s× as big; let it move until an edge reaches the middle.
  const minX = width / 2 - width * scale;
  const minY = height / 2 - height * scale;
  return {
    scale,
    x: Math.min(width / 2, Math.max(minX, view.x)),
    y: Math.min(height / 2, Math.max(minY, view.y)),
  };
}

/** Zooms by `factor` keeping the office point under (px, py) where it is. */
export function zoomAt(view: View, factor: number, px: number, py: number, width: number, height: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const k = scale / view.scale;
  if (scale === MIN_SCALE) return FIT;
  return clampView({ scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k }, width, height);
}

export function panBy(view: View, dx: number, dy: number, width: number, height: number): View {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, width, height);
}

export const isFit = (view: View) => view.scale === 1 && view.x === 0 && view.y === 0;
