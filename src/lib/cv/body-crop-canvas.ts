import type { BodyCropRect } from '../posture/body-crop';
import type { ProcessedImageCanvas } from './image-preprocess';

const DEFAULT_MAX_EDGE = 1200;
const DEFAULT_MIN_WIDTH = 480;
const MAX_UPSCALE_FACTOR = 2;

/**
 * Crop a working HTMLCanvasElement tightly to `crop`, scaling so output width meets
 * `minWidth` (default 480, capped at 2x upscale) while keeping `max(width, height) <= maxEdge`
 * (default 1200). Returns `null` safely in non-DOM or stub-canvas environments.
 */
export function cropCanvasToBody(
  source: HTMLCanvasElement,
  crop: BodyCropRect,
  opts?: { maxEdge?: number; minWidth?: number },
): ProcessedImageCanvas | null {
  if (
    typeof document === 'undefined' ||
    !source ||
    typeof source.getContext !== 'function'
  ) {
    return null;
  }

  if (
    !Number.isFinite(crop.pixelX) ||
    !Number.isFinite(crop.pixelY) ||
    !Number.isFinite(crop.pixelW) ||
    !Number.isFinite(crop.pixelH) ||
    crop.pixelW < 1 ||
    crop.pixelH < 1
  ) {
    return null;
  }

  const maxEdge = Math.max(1, opts?.maxEdge ?? DEFAULT_MAX_EDGE);
  const minWidth = Math.max(1, opts?.minWidth ?? DEFAULT_MIN_WIDTH);

  const srcW = crop.pixelW;
  const srcH = crop.pixelH;

  let scale = 1;
  if (srcW < minWidth) {
    scale = Math.min(MAX_UPSCALE_FACTOR, minWidth / srcW);
  }

  const longest = Math.max(srcW, srcH);
  if (longest * scale > maxEdge) {
    scale = maxEdge / longest;
  }

  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    source,
    crop.pixelX,
    crop.pixelY,
    crop.pixelW,
    crop.pixelH,
    0,
    0,
    width,
    height,
  );

  return {
    canvas: outCanvas,
    width,
    height,
  };
}
