export const MAX_CANVAS_PIXELS = 16_777_216; // Hard iOS Safari single-canvas ceiling (4096 x 4096)

export function getClampedDpr(): number {
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return Math.min(2, Math.max(1, raw));
}

export interface ConfiguredCanvas2D {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
}

export function configureCanvas2D(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): ConfiguredCanvas2D {
  const safeCssW = Math.max(1, Math.round(cssWidth));
  const safeCssH = Math.max(1, Math.round(cssHeight));
  let dpr = getClampedDpr();

  let pixelWidth = Math.max(1, Math.floor(safeCssW * dpr));
  let pixelHeight = Math.max(1, Math.floor(safeCssH * dpr));

  if (pixelWidth * pixelHeight > MAX_CANVAS_PIXELS) {
    const scale = Math.sqrt(MAX_CANVAS_PIXELS / (safeCssW * safeCssH));
    dpr = Math.max(0.5, Math.min(dpr, scale));
    pixelWidth = Math.max(1, Math.floor(safeCssW * dpr));
    pixelHeight = Math.max(1, Math.floor(safeCssH * dpr));
  }

  if (canvas.width !== pixelWidth) {
    canvas.width = pixelWidth;
  }
  if (canvas.height !== pixelHeight) {
    canvas.height = pixelHeight;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  return {
    ctx,
    dpr,
    cssWidth: safeCssW,
    cssHeight: safeCssH,
    pixelWidth,
    pixelHeight,
  };
}

/**
 * Deterministically releases backing-store memory retained by WebKit/iOS Safari
 * when retiring an onscreen or offscreen 2D canvas.
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) {
    return;
  }
  const ctx = canvas.getContext('2d');
  canvas.width = 1;
  canvas.height = 1;
  ctx?.clearRect(0, 0, 1, 1);
  if (canvas.parentElement) {
    canvas.parentElement.removeChild(canvas);
  }
}
