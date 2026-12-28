import { clamp } from './geometry';
import type { LandmarkIndex, NormalizedPoint, OverlayPrimitive } from './types';

export interface BodyCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
  pixelX: number;
  pixelY: number;
  pixelW: number;
  pixelH: number;
}

const CORE_LANDMARK_INDICES: readonly LandmarkIndex[] = [
  0, 7, 8, 11, 12, 23, 24, 25, 26, 27, 28,
];

const VISIBILITY_THRESHOLD = 0.3;
const MIN_PORTRAIT_ASPECT = 0.44;
const MAX_PORTRAIT_ASPECT = 0.66;
const HORIZONTAL_PAD_RATIO = 0.065;
const FOOTROOM_RATIO = 0.065;
const ALREADY_CROPPED_THRESHOLD = 0.88;

function isFinitePoint(pt: NormalizedPoint | undefined): pt is NormalizedPoint {
  return pt !== undefined && Number.isFinite(pt.x) && Number.isFinite(pt.y);
}

function averageFiniteY(
  landmarks: NormalizedPoint[],
  indices: readonly LandmarkIndex[],
  imageHeight: number,
): number | null {
  let sum = 0;
  let count = 0;
  for (const idx of indices) {
    const pt = landmarks[idx];
    if (isFinitePoint(pt)) {
      sum += pt.y * imageHeight;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/**
 * Compute a tight, head-to-toe portrait crop rectangle around the detected user body,
 * stripping surrounding room background while preserving skull crown headroom, feet,
 * arms, and exact isotropic geometry for posture analysis.
 *
 * Returns `null` if inputs are invalid or if the photo is already tightly framed
 * (`w >= 0.88 && h >= 0.88`).
 */
export function computeBodyCropRect(
  landmarks: NormalizedPoint[],
  imageWidth: number,
  imageHeight: number,
): BodyCropRect | null {
  if (
    !Array.isArray(landmarks) ||
    landmarks.length < 33 ||
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return null;
  }

  const maxW = Math.floor(imageWidth);
  const maxH = Math.floor(imageHeight);
  if (maxW < 1 || maxH < 1) {
    return null;
  }

  const collected: NormalizedPoint[] = [];
  for (let i = 0; i < 33; i += 1) {
    const pt = landmarks[i];
    if (isFinitePoint(pt) && (pt.visibility ?? 1) >= VISIBILITY_THRESHOLD) {
      collected.push(pt);
    }
  }

  if (collected.length < 2) {
    collected.length = 0;
    for (const idx of CORE_LANDMARK_INDICES) {
      const pt = landmarks[idx];
      if (isFinitePoint(pt)) {
        collected.push(pt);
      }
    }
  }

  if (collected.length < 2) {
    return null;
  }

  let minPxX = Number.POSITIVE_INFINITY;
  let maxPxX = Number.NEGATIVE_INFINITY;
  let minPxY = Number.POSITIVE_INFINITY;
  let maxPxY = Number.NEGATIVE_INFINITY;

  for (const pt of collected) {
    const px = pt.x * imageWidth;
    const py = pt.y * imageHeight;
    if (px < minPxX) minPxX = px;
    if (px > maxPxX) maxPxX = px;
    if (py < minPxY) minPxY = py;
    if (py > maxPxY) maxPxY = py;
  }

  const rawBodyH = maxPxY - minPxY;
  if (!Number.isFinite(rawBodyH) || rawBodyH <= 1) {
    return null;
  }

  // Estimate crown headroom above minPxY since MediaPipe tops out at eyes/ears, not skull crown
  const eyePxY =
    averageFiniteY(landmarks, [2, 5], imageHeight) ??
    averageFiniteY(landmarks, [7, 8], imageHeight) ??
    minPxY;
  const midShoulderPxY =
    averageFiniteY(landmarks, [11, 12], imageHeight) ?? minPxY + 0.14 * rawBodyH;

  const headToSh = Math.max(midShoulderPxY - eyePxY, 0.08 * rawBodyH);
  const headroom = clamp(0.7 * headToSh, 0.09 * rawBodyH, 0.17 * rawBodyH);
  const footroom = FOOTROOM_RATIO * rawBodyH;

  const topPx = clamp(minPxY - headroom, 0, imageHeight);
  const bottomPx = clamp(maxPxY + footroom, 0, imageHeight);
  const cropH = bottomPx - topPx;
  if (!Number.isFinite(cropH) || cropH < 1) {
    return null;
  }

  // Tight portrait horizontal framing centered on the body
  const rawBodyW = Math.max(0, maxPxX - minPxX);
  const paddedW = rawBodyW + 2 * HORIZONTAL_PAD_RATIO * cropH;
  const clampedW = clamp(paddedW, MIN_PORTRAIT_ASPECT * cropH, MAX_PORTRAIT_ASPECT * cropH);
  const cropW = Math.min(clampedW, imageWidth);

  const centerX = (minPxX + maxPxX) / 2;
  let leftPx = centerX - cropW / 2;
  if (leftPx < 0) {
    leftPx = 0;
  }
  if (leftPx + cropW > imageWidth) {
    leftPx = Math.max(0, imageWidth - cropW);
  }

  const pixelX = Math.max(0, Math.min(maxW - 1, Math.round(leftPx)));
  const pixelY = Math.max(0, Math.min(maxH - 1, Math.round(topPx)));
  const pixelW = Math.max(1, Math.min(maxW - pixelX, Math.round(cropW)));
  const pixelH = Math.max(1, Math.min(maxH - pixelY, Math.round(cropH)));

  const x = pixelX / imageWidth;
  const y = pixelY / imageHeight;
  const w = pixelW / imageWidth;
  const h = pixelH / imageHeight;

  if (w >= ALREADY_CROPPED_THRESHOLD && h >= ALREADY_CROPPED_THRESHOLD) {
    return null;
  }

  return {
    x,
    y,
    w,
    h,
    pixelX,
    pixelY,
    pixelW,
    pixelH,
  };
}

/**
 * Remap normalized pose landmarks from full-image coordinates into the cropped
 * frame's [0, 1] x [0, 1] space while preserving `z` and `visibility`.
 */
export function remapLandmarksToCrop(
  landmarks: NormalizedPoint[],
  crop: BodyCropRect,
  imageWidth: number,
  imageHeight: number,
): NormalizedPoint[] {
  if (
    !Number.isFinite(crop.pixelW) ||
    !Number.isFinite(crop.pixelH) ||
    crop.pixelW <= 0 ||
    crop.pixelH <= 0
  ) {
    return landmarks.map((lm) => ({ ...lm }));
  }

  return landmarks.map((lm) => {
    const next: NormalizedPoint = {
      x: (lm.x * imageWidth - crop.pixelX) / crop.pixelW,
      y: (lm.y * imageHeight - crop.pixelY) / crop.pixelH,
      z: lm.z,
    };
    if (lm.visibility !== undefined) {
      next.visibility = lm.visibility;
    }
    return next;
  });
}

/**
 * Remap normalized OverlayPrimitive[] coordinates from full-image space into
 * a cropped BodyCropRect's [0, 1] x [0, 1] space.
 */
export function remapOverlaysToCrop(
  overlays: OverlayPrimitive[],
  crop: BodyCropRect,
): OverlayPrimitive[] {
  if (
    !Number.isFinite(crop.w) ||
    !Number.isFinite(crop.h) ||
    crop.w <= 0 ||
    crop.h <= 0
  ) {
    return overlays.map((prim) => ({ ...prim }));
  }

  const mapX = (x: number) => (x - crop.x) / crop.w;
  const mapY = (y: number) => (y - crop.y) / crop.h;

  return overlays.map((prim): OverlayPrimitive => {
    switch (prim.kind) {
      case 'dashed_vline': {
        const next: Extract<OverlayPrimitive, { kind: 'dashed_vline' }> = {
          kind: 'dashed_vline',
          x: mapX(prim.x),
        };
        if (prim.y1 !== undefined) next.y1 = mapY(prim.y1);
        if (prim.y2 !== undefined) next.y2 = mapY(prim.y2);
        return next;
      }
      case 'dashed_hline': {
        const next: Extract<OverlayPrimitive, { kind: 'dashed_hline' }> = {
          kind: 'dashed_hline',
          y: mapY(prim.y),
        };
        if (prim.x1 !== undefined) next.x1 = mapX(prim.x1);
        if (prim.x2 !== undefined) next.x2 = mapX(prim.x2);
        return next;
      }
      case 'segment':
        return {
          kind: 'segment',
          from: { x: mapX(prim.from.x), y: mapY(prim.from.y) },
          to: { x: mapX(prim.to.x), y: mapY(prim.to.y) },
        };
      case 'dot': {
        const next: Extract<OverlayPrimitive, { kind: 'dot' }> = {
          kind: 'dot',
          x: mapX(prim.x),
          y: mapY(prim.y),
        };
        if (prim.landmarkIndex !== undefined) {
          next.landmarkIndex = prim.landmarkIndex;
        }
        return next;
      }
    }
  });
}
