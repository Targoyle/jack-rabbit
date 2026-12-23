export type ViewportMetrics = {
  frameBottom: number;
  layoutHeight: number;
  viewportHeight: number;
  viewportOffsetTop: number;
  scale: number;
};

export type KeyboardLayout = {
  keyboardOpen: boolean;
  coveredHeight: number;
  visibleHeight: number;
};

export const MIN_KEYBOARD_HEIGHT = 120;
const MAX_UNZOOMED_SCALE = 1.01;

export const keyboardLayout = (metrics: ViewportMetrics): KeyboardLayout => {
  const { frameBottom, layoutHeight, viewportHeight, viewportOffsetTop, scale } = metrics;

  const zoomed = scale > MAX_UNZOOMED_SCALE;
  if (zoomed || layoutHeight - viewportHeight < MIN_KEYBOARD_HEIGHT) {
    return { keyboardOpen: false, coveredHeight: 0, visibleHeight: layoutHeight };
  }

  const coveredHeight = Math.max(0, Math.round(frameBottom - viewportOffsetTop - viewportHeight));
  return { keyboardOpen: true, coveredHeight, visibleHeight: Math.round(viewportHeight) };
};
