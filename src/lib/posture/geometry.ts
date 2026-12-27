import type { LandmarkIndex, NormalizedPoint, ViewPoseRecord } from './types';

export interface Point2D {
  x: number;
  y: number;
}

export const EPSILON = 1e-4;

/**
 * Convert normalized image coordinates [0, 1] x [0, 1] into isotropic 2D space
 * by scaling x by imageWidth / imageHeight so angles are invariant to aspect ratio.
 */
export function toIsotropic(pt: { x: number; y: number }, aspect: number): Point2D {
  const safeAspect = Number.isFinite(aspect) && aspect > EPSILON ? aspect : 1;
  return {
    x: pt.x * safeAspect,
    y: pt.y,
  };
}

/**
 * Convert isotropic 2D coordinates back into normalized image coordinates.
 */
export function fromIsotropic(pt: Point2D, aspect: number): Point2D {
  const safeAspect = Number.isFinite(aspect) && aspect > EPSILON ? aspect : 1;
  return {
    x: pt.x / safeAspect,
    y: pt.y,
  };
}

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

/**
 * Guarded atan2 in degrees; returns 0 when vector magnitude is below 1e-4 or non-finite.
 */
export function atan2Deg(y: number, x: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
  if (Math.hypot(x, y) < EPSILON) return 0;
  return (Math.atan2(y, x) * 180) / Math.PI;
}

export function midPoint(a: Point2D, b: Point2D): Point2D {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

export function sub2D(a: Point2D, b: Point2D): Point2D {
  return {
    x: a.x - b.x,
    y: a.y - b.y,
  };
}

export function cross2D(u: Point2D, v: Point2D): number {
  return u.x * v.y - u.y * v.x;
}

export function dot2D(u: Point2D, v: Point2D): number {
  return u.x * v.x + u.y * v.y;
}

export function round1(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 10) / 10;
  return r === 0 ? 0 : r;
}

/**
 * Merge manualOverrides over autoLandmarks without mutating the source record.
 */
export function resolveEffectiveLandmarks(
  record: Pick<ViewPoseRecord, 'autoLandmarks' | 'manualOverrides'>,
): NormalizedPoint[] {
  const overrides = record.manualOverrides;
  return record.autoLandmarks.map((pt, idx) => {
    const ov = overrides?.[idx as LandmarkIndex];
    if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
      return {
        ...pt,
        x: ov.x,
        y: ov.y,
      };
    }
    return { ...pt };
  });
}
