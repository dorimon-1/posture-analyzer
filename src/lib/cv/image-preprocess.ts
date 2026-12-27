import type { BlurBox } from '../posture/types';

export interface ProcessedImageCanvas {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const DEFAULT_MAX_EDGE = 1200;
const DEFAULT_JPEG_QUALITY = 0.85;
const PIXELATE_BLOCK_DIVISOR = 12;

function supportsCanvasFilter(ctx: CanvasRenderingContext2D): boolean {
  if (!('filter' in ctx)) {
    return false;
  }
  const previous = ctx.filter;
  try {
    ctx.filter = 'blur(4px)';
    const supported = typeof ctx.filter === 'string' && ctx.filter.includes('blur');
    ctx.filter = previous ?? 'none';
    return supported;
  } catch {
    return false;
  }
}

export async function normalizeImageToCanvas(
  file: Blob,
  opts?: { flippedHorizontal?: boolean; maxEdge?: number },
): Promise<ProcessedImageCanvas> {
  const maxEdge = Math.max(1, opts?.maxEdge ?? DEFAULT_MAX_EDGE);
  const flippedHorizontal = opts?.flippedHorizontal ?? false;

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const srcW = Math.max(1, bitmap.width);
    const srcH = Math.max(1, bitmap.height);
    const longest = Math.max(srcW, srcH);
    const scale = longest > maxEdge ? maxEdge / longest : 1;

    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D context for image normalization');
    }

    if (flippedHorizontal) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    return { canvas, width, height };
  } finally {
    if (typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

export async function renderBlurredJpeg(
  source: HTMLCanvasElement,
  blurBox: BlurBox | null,
  opts?: { quality?: number; forcePixelate?: boolean },
): Promise<Blob> {
  const quality = opts?.quality ?? DEFAULT_JPEG_QUALITY;
  const forcePixelate = opts?.forcePixelate ?? false;

  const width = source.width;
  const height = source.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for JPEG rendering');
  }

  ctx.drawImage(source, 0, 0, width, height);

  if (blurBox !== null) {
    const rx = Math.max(0, Math.min(width, Math.floor(blurBox.x * width)));
    const ry = Math.max(0, Math.min(height, Math.floor(blurBox.y * height)));
    const rw = Math.max(0, Math.min(width - rx, Math.ceil(blurBox.w * width)));
    const rh = Math.max(0, Math.min(height - ry, Math.ceil(blurBox.h * height)));

    if (rw > 0 && rh > 0) {
      const usePixelation = forcePixelate || !supportsCanvasFilter(ctx);

      if (usePixelation) {
        const pixelW = Math.max(2, Math.min(rw, Math.round(rw / PIXELATE_BLOCK_DIVISOR)));
        const pixelH = Math.max(2, Math.min(rh, Math.round(rh / PIXELATE_BLOCK_DIVISOR)));

        const scratch = document.createElement('canvas');
        scratch.width = pixelW;
        scratch.height = pixelH;

        const scratchCtx = scratch.getContext('2d');
        if (!scratchCtx) {
          throw new Error('Failed to acquire 2D context for pixelation fallback');
        }

        scratchCtx.imageSmoothingEnabled = true;
        scratchCtx.drawImage(source, rx, ry, rw, rh, 0, 0, pixelW, pixelH);

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(scratch, 0, 0, pixelW, pixelH, rx, ry, rw, rh);
        ctx.restore();
      } else {
        const radiusPx = Math.max(8, Math.round(Math.max(rw, rh) * 0.12));
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.filter = `blur(${radiusPx}px)`;
        ctx.drawImage(source, 0, 0, width, height);
        ctx.filter = 'none';
        ctx.restore();
      }
    }
  }

  return await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas to image/jpeg Blob'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}
