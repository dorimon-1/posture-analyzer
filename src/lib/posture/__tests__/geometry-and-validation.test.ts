import { describe, it, expect } from 'vitest';
import {
  toIsotropic,
  fromIsotropic,
  clamp,
  atan2Deg,
  midPoint,
  cross2D,
  dot2D,
  resolveEffectiveLandmarks,
} from '../geometry';
import { validateViewPose } from '../validate-pose';
import { deriveFaceBlurBox } from '../face-blur';
import { CANONICAL_DEVIATION_IDS, DRAGGABLE_LANDMARKS_BY_VIEW } from '../types';
import { makeSyntheticView, makeSyntheticQuad, rotateView2D } from './fixtures';

describe('posture domain constants & isotropic geometry', () => {
  it('defines canonical 10 deviations and exact draggable landmark subsets per view', () => {
    expect(CANONICAL_DEVIATION_IDS).toHaveLength(10);
    expect(DRAGGABLE_LANDMARKS_BY_VIEW.front).toHaveLength(14);
    expect(DRAGGABLE_LANDMARKS_BY_VIEW.back).toHaveLength(8);
    expect(DRAGGABLE_LANDMARKS_BY_VIEW.left_side).toHaveLength(6);
    expect(DRAGGABLE_LANDMARKS_BY_VIEW.right_side).toHaveLength(6);
  });

  it('converts normalized coordinates to/from isotropic 2D space and guards degenerate atan2Deg', () => {
    const aspect = 1080 / 1920;
    const iso = toIsotropic({ x: 0.5, y: 0.25 }, aspect);
    expect(iso.x).toBeCloseTo(0.5 * aspect, 6);
    expect(iso.y).toBe(0.25);

    const back = fromIsotropic(iso, aspect);
    expect(back.x).toBeCloseTo(0.5, 6);
    expect(back.y).toBe(0.25);

    expect(atan2Deg(0, 0)).toBe(0);
    expect(atan2Deg(1e-6, -1e-6)).toBe(0);
    expect(atan2Deg(Number.NaN, 1)).toBe(0);
    expect(atan2Deg(1, 1)).toBeCloseTo(45, 5);
    expect(clamp(1.5, 0, 1)).toBe(1);
    expect(clamp(-0.5, 0, 1)).toBe(0);
    expect(clamp(Number.NaN, 0, 1)).toBe(0);
    const mid = midPoint({ x: 0.2, y: 0.4 }, { x: 0.6, y: 0.8 });
    expect(mid.x).toBeCloseTo(0.4, 6);
    expect(mid.y).toBeCloseTo(0.6, 6);
    expect(cross2D({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
    expect(dot2D({ x: 2, y: 3 }, { x: 4, y: 5 })).toBe(23);
  });

  it('merges manualOverrides over autoLandmarks without mutating source', () => {
    const view = makeSyntheticView('front');
    const origX = view.autoLandmarks[11].x;
    view.manualOverrides = { 11: { x: 0.77, y: 0.33 } };
    const effective = resolveEffectiveLandmarks(view);
    expect(effective[11].x).toBe(0.77);
    expect(effective[11].y).toBe(0.33);
    expect(effective[11].visibility).toBe(view.autoLandmarks[11].visibility);
    expect(view.autoLandmarks[11].x).toBe(origX);
  });

  it('rotateView2D simulates CW camera roll via CCW 2D isotropic rotation around (0.5*aspect, 0.5)', () => {
    const front = makeSyntheticView('front', { width: 1080, height: 1920 });
    const back = makeSyntheticView('back', { width: 1080, height: 1920 });
    const aspect = front.imageWidth / front.imageHeight;

    const rotF = rotateView2D(front, 3);
    const rotB = rotateView2D(back, 3);

    const pF11 = toIsotropic(rotF.autoLandmarks[11], aspect);
    const pF12 = toIsotropic(rotF.autoLandmarks[12], aspect);
    const sFront = atan2Deg(pF12.y - pF11.y, Math.abs(pF11.x - pF12.x));

    const pB11 = toIsotropic(rotB.autoLandmarks[11], aspect);
    const pB12 = toIsotropic(rotB.autoLandmarks[12], aspect);
    const sBack = atan2Deg(pB12.y - pB11.y, Math.abs(pB11.x - pB12.x));

    expect(sFront).toBeCloseTo(3.0, 2);
    expect(sBack).toBeCloseTo(-3.0, 2);
    expect((sFront - sBack) / 2).toBeCloseTo(3.0, 2);

    const midShF = midPoint(pF11, pF12);
    const midHipF = midPoint(
      toIsotropic(rotF.autoLandmarks[23], aspect),
      toIsotropic(rotF.autoLandmarks[24], aspect),
    );
    const leanF = atan2Deg(midHipF.x - midShF.x, midHipF.y - midShF.y);
    expect(leanF).toBeCloseTo(3.0, 2);
  });

  it('makeSyntheticQuad builds all 4 valid views across aspect ratios', () => {
    const quad = makeSyntheticQuad({ width: 1080, height: 1920 });
    for (const view of ['front', 'back', 'left_side', 'right_side'] as const) {
      expect(quad[view].autoLandmarks).toHaveLength(33);
      expect(quad[view].worldLandmarks).toHaveLength(33);
      expect(validateViewPose(quad[view], 1).valid).toBe(true);
    }
  });
});

describe('validateViewPose', () => {
  it('passes valid front, back, left_side, and right_side full-body views', () => {
    for (const view of ['front', 'back', 'left_side', 'right_side'] as const) {
      const res = validateViewPose(makeSyntheticView(view), 1);
      expect(res.valid).toBe(true);
      expect(res.blockingErrors).toHaveLength(0);
      expect(res.suggestedSwapView).toBeNull();
    }
  });

  it('blocks when 0 or >1 poses are detected', () => {
    const zero = validateViewPose(makeSyntheticView('front'), 0);
    expect(zero.valid).toBe(false);
    expect(zero.blockingErrors.some((e) => e.code === 'no_pose_detected')).toBe(true);

    const multi = validateViewPose(makeSyntheticView('front'), 2);
    expect(multi.valid).toBe(false);
    expect(multi.blockingErrors.some((e) => e.code === 'multiple_poses')).toBe(true);
  });

  // Review Focus #4: MediaPipe extrapolates off-frame joints with high visibility
  it('blocks required landmark outside [0.02, 0.98] even when visibility is 0.99', () => {
    const view = makeSyntheticView('front');
    view.autoLandmarks[27] = { x: 0.55, y: 1.04, z: 0, visibility: 0.99 };
    const res = validateViewPose(view, 1);
    expect(res.valid).toBe(false);
    expect(res.blockingErrors.some((e) => e.code === 'out_of_frame')).toBe(true);
  });

  it('blocks images below 240x320 and emits soft warning below 480x640', () => {
    const tiny = makeSyntheticView('front', { width: 200, height: 300 });
    const tinyRes = validateViewPose(tiny, 1);
    expect(tinyRes.valid).toBe(false);
    expect(tinyRes.blockingErrors.some((e) => e.code === 'low_resolution')).toBe(true);

    const med = makeSyntheticView('front', { width: 360, height: 480 });
    const medRes = validateViewPose(med, 1);
    expect(medRes.valid).toBe(true);
    expect(medRes.warnings.some((w) => w.code === 'recommended_resolution')).toBe(true);
  });

  it('detects swapped front/back and suggests swap view using x-order and world.z', () => {
    const backInFrontSlot = { ...makeSyntheticView('back'), view: 'front' as const };
    const res1 = validateViewPose(backInFrontSlot, 1);
    expect(res1.valid).toBe(false);
    expect(res1.suggestedSwapView).toBe('back');

    const frontInBackSlot = { ...makeSyntheticView('front'), view: 'back' as const };
    const res2 = validateViewPose(frontInBackSlot, 1);
    expect(res2.valid).toBe(false);
    expect(res2.suggestedSwapView).toBe('front');
  });

  it('detects swapped left_side/right_side and suggests swap view', () => {
    const rightInLeftSlot = { ...makeSyntheticView('right_side'), view: 'left_side' as const };
    const res1 = validateViewPose(rightInLeftSlot, 1);
    expect(res1.valid).toBe(false);
    expect(res1.suggestedSwapView).toBe('right_side');

    const leftInRightSlot = { ...makeSyntheticView('left_side'), view: 'right_side' as const };
    const res2 = validateViewPose(leftInRightSlot, 1);
    expect(res2.valid).toBe(false);
    expect(res2.suggestedSwapView).toBe('left_side');
  });

  it('emits soft warning (not blocking) when required landmark visibility is in [0.50, 0.70)', () => {
    const view = makeSyntheticView('front');
    view.autoLandmarks[25].visibility = 0.6;
    const res = validateViewPose(view, 1);
    expect(res.valid).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('blocks when required landmark visibility is below 0.50', () => {
    const view = makeSyntheticView('front');
    view.autoLandmarks[25].visibility = 0.4;
    const res = validateViewPose(view, 1);
    expect(res.valid).toBe(false);
    expect(res.blockingErrors.some((e) => e.code === 'low_visibility')).toBe(true);
  });
});

describe('deriveFaceBlurBox', () => {
  it('returns null for back view', () => {
    const back = makeSyntheticView('back');
    expect(deriveFaceBlurBox('back', back.autoLandmarks, 0.75)).toBeNull();
  });

  it('returns clamped [0,1] boxes for front (full_face & eye_strip) and side views', () => {
    const front = makeSyntheticView('front');
    const full = deriveFaceBlurBox('front', front.autoLandmarks, 0.75, 'full_face')!;
    const strip = deriveFaceBlurBox('front', front.autoLandmarks, 0.75, 'eye_strip')!;
    expect(full).not.toBeNull();
    expect(strip).not.toBeNull();
    expect(full.h).toBeGreaterThan(strip.h);
    expect(full.w).toBeGreaterThan(strip.w);
    for (const box of [full, strip]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.w).toBeLessThanOrEqual(1);
      expect(box.y + box.h).toBeLessThanOrEqual(1);
    }

    const leftSide = makeSyntheticView('left_side');
    const leftBox = deriveFaceBlurBox('left_side', leftSide.autoLandmarks, 0.75)!;
    expect(leftBox.w).toBeGreaterThan(0.05);
    expect(leftBox.h).toBeGreaterThan(0.05);
    expect(leftBox.x).toBeGreaterThanOrEqual(0);
    expect(leftBox.y).toBeGreaterThanOrEqual(0);
    expect(leftBox.x + leftBox.w).toBeLessThanOrEqual(1);
    expect(leftBox.y + leftBox.h).toBeLessThanOrEqual(1);

    const rightSide = makeSyntheticView('right_side');
    const rightBox = deriveFaceBlurBox('right_side', rightSide.autoLandmarks, 0.75)!;
    expect(rightBox.w).toBeGreaterThan(0.05);
    expect(rightBox.h).toBeGreaterThan(0.05);
  });

  it('clamps boxes near frame edges to [0, 1]', () => {
    const front = makeSyntheticView('front');
    for (let i = 0; i <= 10; i++) {
      front.autoLandmarks[i] = { x: 0.01, y: 0.01, z: 0, visibility: 1 };
    }
    const box = deriveFaceBlurBox('front', front.autoLandmarks, 0.75, 'full_face')!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.w).toBeLessThanOrEqual(1);
    expect(box.y + box.h).toBeLessThanOrEqual(1);
  });
});
