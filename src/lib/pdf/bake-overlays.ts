'use client';

import type { AssessmentDetail } from '@/lib/api/assessment-schemas';
import {
  computeBodyCropRect,
  remapOverlaysToCrop,
  type BodyCropRect,
} from '@/lib/posture/body-crop';
import { OVERLAY_STYLE } from '@/lib/posture/overlays';
import { VIEW_TYPES, type OverlayPrimitive, type ViewType } from '@/lib/posture/types';

export interface BakedPdfImages {
  coverByView: Record<ViewType, string>;
  deviationById: Record<string, string>;
}

export interface BakePhotoOptions {
  maxEdge?: number;
  maxHeight?: number;
  quality?: number;
  cropRect?: BodyCropRect | null;
}

const DEFAULT_MAX_EDGE = 1000;
const DEFAULT_COVER_MAX_HEIGHT = 800;
const DEFAULT_DEVIATION_MAX_HEIGHT = 1000;
const DEFAULT_JPEG_QUALITY = 0.85;

/**
 * Enforce strictly same-origin proxy paths (`/api/assessments/<id>/photos/<view>`)
 * so canvas baking never triggers cross-origin CORS tainting against Vercel Blob URLs.
 */
function assertSameOriginPhotoUrl(photoUrl: string): string {
  if (
    typeof photoUrl !== 'string' ||
    !photoUrl.startsWith('/api/assessments/') ||
    photoUrl.startsWith('//') ||
    photoUrl.includes('..')
  ) {
    throw new Error(
      `PDF photo baking requires a same-origin /api/assessments/ proxy URL; received: ${String(photoUrl)}`,
    );
  }
  return photoUrl;
}

function resolveProxyPhotoUrl(assessment: AssessmentDetail, view: ViewType): string {
  const candidate = assessment.views[view]?.photoProxyUrl;
  if (candidate && candidate.length > 0) {
    return assertSameOriginPhotoUrl(candidate);
  }
  return assertSameOriginPhotoUrl(
    `/api/assessments/${encodeURIComponent(assessment.id)}/photos/${view}`,
  );
}

function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  opts?: BakePhotoOptions,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(Number.isFinite(srcWidth) ? srcWidth : 900));
  const safeH = Math.max(1, Math.round(Number.isFinite(srcHeight) ? srcHeight : 1200));

  if (opts?.maxEdge && opts.maxEdge > 0) {
    const longest = Math.max(safeW, safeH);
    if (longest > opts.maxEdge) {
      const ratio = opts.maxEdge / longest;
      return {
        width: Math.max(1, Math.round(safeW * ratio)),
        height: Math.max(1, Math.round(safeH * ratio)),
      };
    }
    return { width: safeW, height: safeH };
  }

  if (opts?.maxHeight && opts.maxHeight > 0) {
    if (safeH > opts.maxHeight) {
      const ratio = opts.maxHeight / safeH;
      return {
        width: Math.max(1, Math.round(safeW * ratio)),
        height: Math.max(1, Math.round(safeH * ratio)),
      };
    }
    return { width: safeW, height: safeH };
  }

  const longest = Math.max(safeW, safeH);
  if (longest > DEFAULT_MAX_EDGE) {
    const ratio = DEFAULT_MAX_EDGE / longest;
    return {
      width: Math.max(1, Math.round(safeW * ratio)),
      height: Math.max(1, Math.round(safeH * ratio)),
    };
  }
  return { width: safeW, height: safeH };
}

function drawOverlayPrimitives(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  overlays: OverlayPrimitive[],
): void {
  if (overlays.length === 0) return;

  const scale = Math.max(height, 1) / 1000;
  const dashLen = 6 * scale;
  const dashWidth = 2 * scale;
  const segmentWidth = 2.5 * scale;
  const dotRadius = 5 * scale;
  const dotStrokeWidth = 1.5 * scale;

  const dashed = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dashed_vline' | 'dashed_hline' }> =>
      p.kind === 'dashed_vline' || p.kind === 'dashed_hline',
  );
  const segments = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'segment' }> => p.kind === 'segment',
  );
  const dots = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dot' }> => p.kind === 'dot',
  );

  // 1. Alternating light + dark dashed plumb/level reference lines
  for (const prim of dashed) {
    const x1 = prim.kind === 'dashed_vline' ? prim.x * width : (prim.x1 ?? 0) * width;
    const y1 = prim.kind === 'dashed_vline' ? (prim.y1 ?? 0) * height : prim.y * height;
    const x2 = prim.kind === 'dashed_vline' ? prim.x * width : (prim.x2 ?? 1) * width;
    const y2 = prim.kind === 'dashed_vline' ? (prim.y2 ?? 1) * height : prim.y * height;

    ctx.save();
    ctx.lineWidth = dashWidth;
    ctx.lineCap = 'butt';
    ctx.setLineDash([dashLen, dashLen]);

    // White halo dash offset by one dash length
    ctx.strokeStyle = OVERLAY_STYLE.dashLight;
    ctx.lineDashOffset = dashLen;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Dark primary dash
    ctx.strokeStyle = OVERLAY_STYLE.dashDark;
    ctx.lineDashOffset = 0;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Red connecting segments
  for (const prim of segments) {
    ctx.save();
    ctx.strokeStyle = OVERLAY_STYLE.segmentColor;
    ctx.lineWidth = segmentWidth;
    ctx.lineCap = 'round';
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(prim.from.x * width, prim.from.y * height);
    ctx.lineTo(prim.to.x * width, prim.to.y * height);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Yellow landmark dots with amber border
  for (const prim of dots) {
    ctx.save();
    ctx.fillStyle = OVERLAY_STYLE.dotFill;
    ctx.strokeStyle = OVERLAY_STYLE.dotStroke;
    ctx.lineWidth = dotStrokeWidth;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(prim.x * width, prim.y * height, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Fetch a posture photo strictly from the same-origin proxy endpoint and decode as an ImageBitmap.
 */
export async function loadSameOriginPhoto(proxyUrl: string): Promise<ImageBitmap> {
  const safeUrl = assertSameOriginPhotoUrl(proxyUrl);
  const response = await fetch(safeUrl, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`Failed to fetch photo for PDF export (${response.status}): ${safeUrl}`);
  }
  const blob = await response.blob();
  return createImageBitmap(blob);
}

/**
 * Render an ImageBitmap + OverlayPrimitive[] onto an offscreen canvas and return a JPEG data URL.
 */
export function bakeAnnotatedPhotoJpeg(
  bitmap: ImageBitmap,
  overlays: OverlayPrimitive[],
  opts?: BakePhotoOptions,
): string {
  const crop = opts?.cropRect ?? null;
  const activeCrop =
    crop &&
    Number.isFinite(crop.pixelX) &&
    Number.isFinite(crop.pixelY) &&
    Number.isFinite(crop.pixelW) &&
    Number.isFinite(crop.pixelH) &&
    Number.isFinite(crop.w) &&
    Number.isFinite(crop.h) &&
    crop.pixelW > 0 &&
    crop.pixelH > 0 &&
    crop.w > 0 &&
    crop.h > 0
      ? crop
      : null;

  const srcW = activeCrop ? activeCrop.pixelW : bitmap.width;
  const srcH = activeCrop ? activeCrop.pixelH : bitmap.height;
  const { width, height } = computeTargetDimensions(srcW, srcH, opts);
  const quality = opts?.quality ?? DEFAULT_JPEG_QUALITY;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for PDF overlay baking.');
  }

  if (activeCrop) {
    ctx.drawImage(
      bitmap,
      activeCrop.pixelX,
      activeCrop.pixelY,
      activeCrop.pixelW,
      activeCrop.pixelH,
      0,
      0,
      width,
      height,
    );
    drawOverlayPrimitives(ctx, width, height, remapOverlaysToCrop(overlays, activeCrop));
  } else {
    ctx.drawImage(bitmap, 0, 0, width, height);
    drawOverlayPrimitives(ctx, width, height, overlays);
  }

  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Fetch JPEG bytes strictly via same-origin `/api/assessments/[id]/photos/[view]`,
 * draw onto an offscreen canvas with `OVERLAY_STYLE` primitives, and export a JPEG data URL.
 */
export async function bakePhotoWithOverlays(
  photoUrl: string,
  overlays: OverlayPrimitive[],
  opts?: { maxEdge?: number; quality?: number; cropRect?: BodyCropRect | null },
): Promise<string> {
  const bitmap = await loadSameOriginPhoto(photoUrl);
  try {
    return bakeAnnotatedPhotoJpeg(bitmap, overlays, {
      maxEdge: opts?.maxEdge ?? DEFAULT_MAX_EDGE,
      quality: opts?.quality ?? DEFAULT_JPEG_QUALITY,
      cropRect: opts?.cropRect ?? null,
    });
  } finally {
    bitmap.close?.();
  }
}

/**
 * Fetch all 4 assessment views once via same-origin proxy endpoints, bake 4 clean cover JPEGs
 * and 1 annotated JPEG per detected deviation, and close all decoded bitmaps in `finally`.
 */
export async function bakeAssessmentPdfImages(
  assessment: AssessmentDetail,
): Promise<BakedPdfImages> {
  const bitmaps = new Map<ViewType, ImageBitmap>();

  try {
    const settled = await Promise.allSettled(
      VIEW_TYPES.map(async (view) => {
        const proxyUrl = resolveProxyPhotoUrl(assessment, view);
        const bitmap = await loadSameOriginPhoto(proxyUrl);
        return { view, bitmap };
      }),
    );

    let firstError: unknown = null;
    for (const entry of settled) {
      if (entry.status === 'fulfilled') {
        bitmaps.set(entry.value.view, entry.value.bitmap);
      } else if (firstError === null) {
        firstError = entry.reason;
      }
    }

    if (firstError !== null) {
      throw firstError;
    }

    const cropByView = {} as Record<ViewType, BodyCropRect | null>;
    for (const view of VIEW_TYPES) {
      const viewDto = assessment.views[view];
      cropByView[view] = computeBodyCropRect(
        viewDto.autoLandmarks,
        viewDto.imageWidth,
        viewDto.imageHeight,
      );
    }

    const coverByView = {} as Record<ViewType, string>;
    for (const view of VIEW_TYPES) {
      const bitmap = bitmaps.get(view);
      if (!bitmap) {
        throw new Error(`Missing decoded photo bitmap for view "${view}".`);
      }
      coverByView[view] = bakeAnnotatedPhotoJpeg(bitmap, [], {
        maxHeight: DEFAULT_COVER_MAX_HEIGHT,
        quality: DEFAULT_JPEG_QUALITY,
        cropRect: cropByView[view],
      });
    }

    const deviationById: Record<string, string> = {};
    for (const deviation of assessment.deviations) {
      if (!deviation.detected) continue;
      const bitmap = bitmaps.get(deviation.primaryView);
      if (!bitmap) {
        throw new Error(
          `Missing decoded photo bitmap for deviation "${deviation.id}" (view "${deviation.primaryView}").`,
        );
      }
      deviationById[deviation.id] = bakeAnnotatedPhotoJpeg(bitmap, deviation.overlays, {
        maxHeight: DEFAULT_DEVIATION_MAX_HEIGHT,
        quality: DEFAULT_JPEG_QUALITY,
        cropRect: cropByView[deviation.primaryView],
      });
    }

    return { coverByView, deviationById };
  } finally {
    for (const bitmap of bitmaps.values()) {
      bitmap.close?.();
    }
  }
}
