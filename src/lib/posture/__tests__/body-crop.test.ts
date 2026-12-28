import { describe, it, expect } from 'vitest';
import { analyzePosture } from '../analyze';
import {
  computeBodyCropRect,
  remapLandmarksToCrop,
  remapOverlaysToCrop,
  type BodyCropRect,
} from '../body-crop';
import { VIEW_TYPES, type NormalizedPoint, type OverlayPrimitive, type ViewPoseRecord, type ViewType } from '../types';
import { makeSyntheticQuad, makeSyntheticView } from './fixtures';

/**
 * Embed a normalized pose (whose coordinates assume [0, 1] x [0, 1] on its source dimensions)
 * inside a larger room photo at a given pixel offset and uniform pixel scale, preserving exact
 * isotropic proportions.
 */
function embedViewInWideRoom(
  view: ViewPoseRecord,
  roomW: number,
  roomH: number,
  scale: number,
  offsetPxX: number,
  offsetPxY: number,
): ViewPoseRecord {
  const autoLandmarks: NormalizedPoint[] = view.autoLandmarks.map((lm) => ({
    ...lm,
    x: (offsetPxX + lm.x * view.imageWidth * scale) / roomW,
    y: (offsetPxY + lm.y * view.imageHeight * scale) / roomH,
  }));
  return {
    ...view,
    imageWidth: roomW,
    imageHeight: roomH,
    autoLandmarks,
    worldLandmarks: view.worldLandmarks.map((w) => ({ ...w })),
    manualOverrides: {},
  };
}

describe('body-crop geometry', () => {
  it('returns null for incomplete landmarks or invalid dimensions', () => {
    const validView = makeSyntheticView('front');
    expect(computeBodyCropRect(validView.autoLandmarks.slice(0, 32), 900, 1200)).toBeNull();
    expect(computeBodyCropRect([], 900, 1200)).toBeNull();
    expect(computeBodyCropRect(validView.autoLandmarks, 0, 1200)).toBeNull();
    expect(computeBodyCropRect(validView.autoLandmarks, 900, -100)).toBeNull();
    expect(computeBodyCropRect(validView.autoLandmarks, Number.NaN, 1200)).toBeNull();
  });

  it('tightly crops a wide room photo, stripping >65% of background while keeping head & feet inside [0.04, 0.96]', () => {
    const base = makeSyntheticView('front', { width: 900, height: 1200 });
    // Place the person inside a 1600x1200 wide room photo (off-center right, occupying ~60% height)
    const roomW = 1600;
    const roomH = 1200;
    const wide = embedViewInWideRoom(base, roomW, roomH, 0.6, 700, 240);

    const crop = computeBodyCropRect(wide.autoLandmarks, roomW, roomH);
    expect(crop).not.toBeNull();
    const rect = crop as BodyCropRect;

    // Exact integer pixel bounds strictly inside image
    expect(Number.isInteger(rect.pixelX)).toBe(true);
    expect(Number.isInteger(rect.pixelY)).toBe(true);
    expect(Number.isInteger(rect.pixelW)).toBe(true);
    expect(Number.isInteger(rect.pixelH)).toBe(true);
    expect(rect.pixelX).toBeGreaterThanOrEqual(0);
    expect(rect.pixelY).toBeGreaterThanOrEqual(0);
    expect(rect.pixelX + rect.pixelW).toBeLessThanOrEqual(roomW);
    expect(rect.pixelY + rect.pixelH).toBeLessThanOrEqual(roomH);

    // Normalized coordinates match pixel coordinates exactly
    expect(rect.x).toBeCloseTo(rect.pixelX / roomW, 10);
    expect(rect.y).toBeCloseTo(rect.pixelY / roomH, 10);
    expect(rect.w).toBeCloseTo(rect.pixelW / roomW, 10);
    expect(rect.h).toBeCloseTo(rect.pixelH / roomH, 10);

    // Strips > 65% of room clutter area
    expect(rect.w * rect.h).toBeLessThan(0.35);

    // Portrait aspect ratio inside [0.44, 0.66] (within 1px rounding tolerance)
    const ratio = rect.pixelW / rect.pixelH;
    expect(ratio).toBeGreaterThanOrEqual(0.43);
    expect(ratio).toBeLessThanOrEqual(0.67);

    // Remapped landmarks keep head & feet inside [0.04, 0.96] and body span in [0.40, 0.90]
    const remapped = remapLandmarksToCrop(wide.autoLandmarks, rect, roomW, roomH);
    expect(remapped).toHaveLength(33);

    const minY = Math.min(...remapped.map((p) => p.y));
    const maxY = Math.max(...remapped.map((p) => p.y));
    const minX = Math.min(...remapped.map((p) => p.x));
    const maxX = Math.max(...remapped.map((p) => p.x));

    expect(minY).toBeGreaterThanOrEqual(0.04);
    expect(maxY).toBeLessThanOrEqual(0.96);
    expect(minX).toBeGreaterThanOrEqual(0.04);
    expect(maxX).toBeLessThanOrEqual(0.96);

    const midEarY = (remapped[7].y + remapped[8].y) / 2;
    const midAnkleY = (remapped[27].y + remapped[28].y) / 2;
    const bodySpan = midAnkleY - midEarY;
    expect(bodySpan).toBeGreaterThanOrEqual(0.4);
    expect(bodySpan).toBeLessThanOrEqual(0.9);
  });

  it('is idempotent: returns null on already-cropped photos across all 4 views', () => {
    for (const vt of VIEW_TYPES) {
      const base = makeSyntheticView(vt, { width: 900, height: 1200 });
      const wide = embedViewInWideRoom(base, 1600, 1200, 0.65, 450, 200);

      const firstCrop = computeBodyCropRect(wide.autoLandmarks, 1600, 1200);
      expect(firstCrop).not.toBeNull();
      const rect = firstCrop as BodyCropRect;

      const remapped = remapLandmarksToCrop(wide.autoLandmarks, rect, 1600, 1200);
      const secondCrop = computeBodyCropRect(remapped, rect.pixelW, rect.pixelH);
      expect(secondCrop).toBeNull();
    }
  });

  it('preserves visibility and z on remapLandmarksToCrop and falls back to core landmarks when visibility is low', () => {
    const base = makeSyntheticView('front', { width: 900, height: 1200 });
    const wide = embedViewInWideRoom(base, 1600, 1200, 0.55, 500, 260);
    const lowVis = wide.autoLandmarks.map((lm, i) => ({
      ...lm,
      z: -0.05 * i,
      visibility: 0.1,
    }));

    const crop = computeBodyCropRect(lowVis, 1600, 1200);
    expect(crop).not.toBeNull();
    const remapped = remapLandmarksToCrop(lowVis, crop as BodyCropRect, 1600, 1200);
    expect(remapped[0].z).toBe(lowVis[0].z);
    expect(remapped[11].z).toBe(lowVis[11].z);
    expect(remapped[11].visibility).toBe(0.1);
  });

  it('guarantees exact biomechanical invariance: analyzePosture(croppedQuad) matches analyzePosture(originalQuad) within 1e-4 deg', () => {
    const baseQuad = makeSyntheticQuad({
      width: 900,
      height: 1200,
      upperRotDeg: 9,
      lowerRotDeg: 11,
      thoracicLeanDeg: 2.5,
      headTiltDeg: 3.5,
      roundedShDeg: 7.5,
      forwardHeadDeg: 15,
      shoulderImbDeg: 2.5,
      hipImbDeg: 2.5,
      kneeVarusDeg: 5.5,
      swaybackDeg: 7.5,
    });

    // Embed each view at different offsets & scales in wide room photos
    const originalQuad: Record<ViewType, ViewPoseRecord> = {
      front: embedViewInWideRoom(baseQuad.front, 1600, 1200, 0.58, 520, 220),
      left_side: embedViewInWideRoom(baseQuad.left_side, 1600, 1200, 0.62, 340, 190),
      right_side: embedViewInWideRoom(baseQuad.right_side, 1600, 1200, 0.55, 680, 260),
      back: embedViewInWideRoom(baseQuad.back, 1600, 1200, 0.60, 480, 210),
    };

    const croppedQuad = {} as Record<ViewType, ViewPoseRecord>;
    for (const vt of VIEW_TYPES) {
      const orig = originalQuad[vt];
      const crop = computeBodyCropRect(orig.autoLandmarks, orig.imageWidth, orig.imageHeight);
      expect(crop).not.toBeNull();
      const rect = crop as BodyCropRect;
      croppedQuad[vt] = {
        ...orig,
        imageWidth: rect.pixelW,
        imageHeight: rect.pixelH,
        autoLandmarks: remapLandmarksToCrop(
          orig.autoLandmarks,
          rect,
          orig.imageWidth,
          orig.imageHeight,
        ),
      };
    }

    const origResult = analyzePosture(originalQuad);
    const cropResult = analyzePosture(croppedQuad);

    expect(cropResult.score).toBe(origResult.score);
    expect(cropResult.deviationsCount).toBe(origResult.deviationsCount);
    expect(cropResult.deviations).toHaveLength(origResult.deviations.length);

    for (let i = 0; i < origResult.deviations.length; i += 1) {
      const origDev = origResult.deviations[i];
      const cropDev = cropResult.deviations[i];
      expect(cropDev.id).toBe(origDev.id);
      expect(cropDev.direction).toBe(origDev.direction);
      expect(cropDev.severity).toBe(origDev.severity);
      expect(cropDev.detected).toBe(origDev.detected);
      expect(Math.abs(cropDev.metricDeg - origDev.metricDeg)).toBeLessThan(1e-4);
    }
  });

  it('remapOverlaysToCrop accurately maps all 4 overlay primitive kinds', () => {
    const crop: BodyCropRect = {
      x: 0.25,
      y: 0.1,
      w: 0.5,
      h: 0.8,
      pixelX: 400,
      pixelY: 120,
      pixelW: 800,
      pixelH: 960,
    };

    const overlays: OverlayPrimitive[] = [
      { kind: 'dashed_vline', x: 0.5 },
      { kind: 'dashed_vline', x: 0.6, y1: 0.3, y2: 0.7 },
      { kind: 'dashed_hline', y: 0.5 },
      { kind: 'dashed_hline', y: 0.3, x1: 0.35, x2: 0.65 },
      { kind: 'segment', from: { x: 0.4, y: 0.26 }, to: { x: 0.6, y: 0.74 } },
      { kind: 'dot', x: 0.5, y: 0.5, landmarkIndex: 11 },
      { kind: 'dot', x: 0.35, y: 0.9 },
    ];

    const mapped = remapOverlaysToCrop(overlays, crop);
    expect(mapped).toHaveLength(overlays.length);

    // dashed_vline without y1/y2
    expect(mapped[0]).toEqual({ kind: 'dashed_vline', x: 0.5 });

    // dashed_vline with y1/y2
    expect(mapped[1].kind).toBe('dashed_vline');
    if (mapped[1].kind === 'dashed_vline') {
      expect(mapped[1].x).toBeCloseTo(0.7, 10);
      expect(mapped[1].y1).toBeCloseTo(0.25, 10);
      expect(mapped[1].y2).toBeCloseTo(0.75, 10);
    }

    // dashed_hline without x1/x2
    expect(mapped[2]).toEqual({ kind: 'dashed_hline', y: 0.5 });

    // dashed_hline with x1/x2
    expect(mapped[3].kind).toBe('dashed_hline');
    if (mapped[3].kind === 'dashed_hline') {
      expect(mapped[3].y).toBeCloseTo(0.25, 10);
      expect(mapped[3].x1).toBeCloseTo(0.2, 10);
      expect(mapped[3].x2).toBeCloseTo(0.8, 10);
    }

    // segment
    expect(mapped[4].kind).toBe('segment');
    if (mapped[4].kind === 'segment') {
      expect(mapped[4].from.x).toBeCloseTo(0.3, 10);
      expect(mapped[4].from.y).toBeCloseTo(0.2, 10);
      expect(mapped[4].to.x).toBeCloseTo(0.7, 10);
      expect(mapped[4].to.y).toBeCloseTo(0.8, 10);
    }

    // dot with landmarkIndex
    expect(mapped[5].kind).toBe('dot');
    if (mapped[5].kind === 'dot') {
      expect(mapped[5].x).toBeCloseTo(0.5, 10);
      expect(mapped[5].y).toBeCloseTo(0.5, 10);
      expect(mapped[5].landmarkIndex).toBe(11);
    }

    // virtual dot without landmarkIndex
    expect(mapped[6].kind).toBe('dot');
    if (mapped[6].kind === 'dot') {
      expect(mapped[6].x).toBeCloseTo(0.2, 10);
      expect(mapped[6].y).toBeCloseTo(1.0, 10);
      expect('landmarkIndex' in mapped[6]).toBe(false);
    }
  });
});
