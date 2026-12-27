import { describe, it, expect } from 'vitest';
import { analyzePosture, estimateCameraRoll } from '../analyze';
import { compareAssessments } from '../compare';
import { getEducationalCopy, NON_DIAGNOSTIC_DISCLAIMER } from '../educational-copy';
import { OVERLAY_STYLE, buildDeviationOverlays } from '../overlays';
import {
  DEVIATION_THRESHOLDS,
  DEVIATION_WEIGHTS,
  classifySeverity,
  computeOverallScore,
  getScoreBand,
  severityIntensity,
} from '../thresholds';
import { CANONICAL_DEVIATION_IDS } from '../types';
import { makeSyntheticQuad, rotateView2D } from './fixtures';

describe('thresholds & C0 scoring', () => {
  it('deviation weights sum to exactly 100 and match spec', () => {
    const sum = Object.values(DEVIATION_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
    expect(DEVIATION_WEIGHTS.forward_head).toBe(12);
    expect(DEVIATION_WEIGHTS.swayback_posture).toBe(12);
    expect(DEVIATION_WEIGHTS.thoracic_misalignment).toBe(11);
    expect(DEVIATION_WEIGHTS.head_tilt).toBe(7);
    expect(Object.keys(DEVIATION_THRESHOLDS)).toHaveLength(10);
  });

  it('uses half-open intervals for classifySeverity and is C0 continuous in severityIntensity', () => {
    const [t0, t1, t2] = [4.0, 8.0, 13.0];
    const tCap = t2 + (t2 - t1); // 18.0

    // Half-open interval classification
    expect(classifySeverity(3.999, t0, t1, t2)).toBe('normal');
    expect(classifySeverity(4.0, t0, t1, t2)).toBe('mild');
    expect(classifySeverity(7.999, t0, t1, t2)).toBe('mild');
    expect(classifySeverity(8.0, t0, t1, t2)).toBe('moderate');
    expect(classifySeverity(12.999, t0, t1, t2)).toBe('moderate');
    expect(classifySeverity(13.0, t0, t1, t2)).toBe('severe');
    expect(classifySeverity(25.0, t0, t1, t2)).toBe('severe');

    // Exact boundary values & C0 continuity
    expect(severityIntensity(0, t0, t1, t2)).toBe(0);
    expect(severityIntensity(t0 - 1e-6, t0, t1, t2)).toBe(0);
    expect(severityIntensity(t0, t0, t1, t2)).toBe(0);
    expect(severityIntensity(t0 + 1e-6, t0, t1, t2)).toBeCloseTo(0, 5);

    expect(severityIntensity(t1 - 1e-6, t0, t1, t2)).toBeCloseTo(0.35, 5);
    expect(severityIntensity(t1, t0, t1, t2)).toBeCloseTo(0.35, 6);
    expect(severityIntensity(t1 + 1e-6, t0, t1, t2)).toBeCloseTo(0.35, 5);

    expect(severityIntensity(t2 - 1e-6, t0, t1, t2)).toBeCloseTo(0.7, 5);
    expect(severityIntensity(t2, t0, t1, t2)).toBeCloseTo(0.7, 6);
    expect(severityIntensity(t2 + 1e-6, t0, t1, t2)).toBeCloseTo(0.7, 5);

    expect(severityIntensity(tCap - 1e-6, t0, t1, t2)).toBeCloseTo(1.0, 5);
    expect(severityIntensity(tCap, t0, t1, t2)).toBe(1.0);
    expect(severityIntensity(tCap + 10, t0, t1, t2)).toBe(1.0);
  });

  it('normalizes partial-view weights, handles empty list, caps at 0/100, and assigns color bands', () => {
    expect(computeOverallScore([])).toBe(100.0);
    // Partial view: total weight 50, total deduction 10 => 80.0
    expect(
      computeOverallScore([
        { weight: 20, deduction: 4 },
        { weight: 30, deduction: 6 },
      ]),
    ).toBe(80.0);
    // All severe => 0.0
    expect(computeOverallScore([{ weight: 100, deduction: 100 }])).toBe(0.0);
    // Over-deducted clamps to 0.0
    expect(computeOverallScore([{ weight: 10, deduction: 15 }])).toBe(0.0);

    expect(getScoreBand(100)).toBe('green');
    expect(getScoreBand(85.0)).toBe('green');
    expect(getScoreBand(84.9)).toBe('amber');
    expect(getScoreBand(65.0)).toBe('amber');
    expect(getScoreBand(64.9)).toBe('red');
    expect(getScoreBand(0)).toBe('red');
  });
});

describe('analyzePosture & scoring', () => {
  it('neutral skeleton scores 100.0% with 0 deviations in canonical order', () => {
    const res = analyzePosture(makeSyntheticQuad());
    expect(res.score).toBe(100.0);
    expect(res.deviationsCount).toBe(0);
    expect(res.deviations).toHaveLength(10);
    expect(res.deviations.map((d) => d.id)).toEqual([...CANONICAL_DEVIATION_IDS]);
    expect(res.deviations.map((d) => d.orderIndex)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(res.estimatedCameraRollDeg).toBeNull();
    expect(res.globalWarnings).toEqual([]);
    expect(res.analysisVersion).toBe('1.0');
  });

  // Review Focus #1: Portrait 9:16 aspect invariance
  it('computes identical angles for 1080x1920 portrait vs 1000x1000 square geometry', () => {
    const square = analyzePosture(
      makeSyntheticQuad({
        width: 1000,
        height: 1000,
        forwardHeadDeg: 14,
        kneeVarusDeg: 5,
        thoracicLeanDeg: 2.5,
        swaybackDeg: 7.5,
      }),
    );
    const portrait = analyzePosture(
      makeSyntheticQuad({
        width: 1080,
        height: 1920,
        forwardHeadDeg: 14,
        kneeVarusDeg: 5,
        thoracicLeanDeg: 2.5,
        swaybackDeg: 7.5,
      }),
    );

    for (const id of ['forward_head', 'knee_alignment', 'thoracic_misalignment', 'swayback_posture'] as const) {
      const sq = square.deviations.find((d) => d.id === id)!;
      const pt = portrait.deviations.find((d) => d.id === id)!;
      expect(pt.metricDeg).toBeCloseTo(sq.metricDeg, 1);
    }
    expect(portrait.score).toBeCloseTo(square.score, 1);
  });

  it('cancels +3° fixed-tripod camera roll across shoulders, hips, thoracic lean, and head tilt', () => {
    const quad = makeSyntheticQuad();
    quad.front = rotateView2D(quad.front, 3);
    quad.back = rotateView2D(quad.back, 3);
    const roll = estimateCameraRoll(quad.front, quad.back);
    expect(roll.isConsistent).toBe(true);
    expect(roll.estimatedRollDeg).toBeCloseTo(3.0, 1);

    const res = analyzePosture(quad, { applyRollComp: true });
    expect(res.estimatedCameraRollDeg).toBeCloseTo(3.0, 1);
    for (const id of ['shoulder_imbalance', 'hip_imbalance', 'thoracic_misalignment', 'head_tilt'] as const) {
      expect(Math.abs(res.deviations.find((d) => d.id === id)!.metricDeg)).toBeLessThan(0.3);
    }
    expect(res.globalWarnings.some((w) => w.includes('auto-compensated'))).toBe(true);

    // When applyRollComp is false, head_tilt retains the ~3° camera roll
    const uncomp = analyzePosture(quad, { applyRollComp: false });
    expect(uncomp.deviations.find((d) => d.id === 'head_tilt')!.metricDeg).toBeCloseTo(3.0, 1);
  });

  it('warns when front and back roll signals shift inconsistently (>3.5° with spread >1.2°)', () => {
    const quad = makeSyntheticQuad();
    // Tilt only front shoulders by 5° while leaving hips and thoracic lean unchanged
    const dy = 0.09 * Math.tan((5 * Math.PI) / 180);
    quad.front.autoLandmarks[11].y -= dy;
    quad.front.autoLandmarks[12].y += dy;
    const roll = estimateCameraRoll(quad.front, quad.back);
    expect(roll.isConsistent).toBe(false);
    expect(roll.estimatedRollDeg).toBeNull();
    expect(roll.warnings.some((w) => w.includes('Camera angle or stance shifted'))).toBe(true);
  });

  it('detects all 10 deviations with correct sign, dynamic knee title, overlays, and calibrated score', () => {
    const quad = makeSyntheticQuad({
      upperRotDeg: 9,
      lowerRotDeg: 11,
      thoracicLeanDeg: 2.5,
      headTiltDeg: 3.5,
      roundedShDeg: 7.5,
      forwardHeadDeg: 14,
      shoulderImbDeg: 2.5,
      hipImbDeg: 2.5,
      kneeVarusDeg: 5.5,
      swaybackDeg: 7.5,
    });
    const res = analyzePosture(quad);
    expect(res.deviationsCount).toBe(10);
    expect(res.score).toBeGreaterThan(68);
    expect(res.score).toBeLessThan(82);
    expect(res.deviations.find((d) => d.id === 'knee_alignment')!.title).toBe('Varus knees');
    for (const d of res.deviations) {
      expect(d.detected).toBe(true);
      expect(d.severity).not.toBe('normal');
      expect(d.overlays.length).toBeGreaterThan(0);
      expect(getEducationalCopy(d.id, d.direction).effects.length).toBeGreaterThan(0);
      expect(getEducationalCopy(d.id, d.direction).causes.length).toBeGreaterThan(0);
    }
    expect(NON_DIAGNOSTIC_DISCLAIMER).toBe(
      'This report describes what the camera measured. It is not a medical diagnosis.',
    );
  });

  it('detects opposite directions: valgus knees, retracted head, posterior pelvic shift, left/right variants', () => {
    const quad = makeSyntheticQuad({
      upperRotDeg: -10,
      lowerRotDeg: -12,
      thoracicLeanDeg: -3.2,
      headTiltDeg: -4.0,
      forwardHeadDeg: -12,
      shoulderImbDeg: -3.0,
      hipImbDeg: -3.0,
      kneeVarusDeg: -5.5,
      swaybackDeg: -8.0,
    });
    const res = analyzePosture(quad);

    const upper = res.deviations.find((d) => d.id === 'upper_body_rotation')!;
    expect(upper.direction).toBe('right_forward');
    expect(upper.primaryView).toBe('right_side');

    const lower = res.deviations.find((d) => d.id === 'lower_body_rotation')!;
    expect(lower.direction).toBe('left_forward');
    expect(lower.primaryView).toBe('left_side');

    const thor = res.deviations.find((d) => d.id === 'thoracic_misalignment')!;
    expect(thor.direction).toBe('left_lean');

    const head = res.deviations.find((d) => d.id === 'head_tilt')!;
    expect(head.direction).toBe('left_tilt');

    const fhp = res.deviations.find((d) => d.id === 'forward_head')!;
    expect(fhp.direction).toBe('retracted');
    expect(fhp.findingText).toContain('behind');

    const sh = res.deviations.find((d) => d.id === 'shoulder_imbalance')!;
    expect(sh.direction).toBe('right_higher');

    const hip = res.deviations.find((d) => d.id === 'hip_imbalance')!;
    expect(hip.direction).toBe('right_higher');

    const knee = res.deviations.find((d) => d.id === 'knee_alignment')!;
    expect(knee.direction).toBe('valgus');
    expect(knee.title).toBe('Valgus knees');

    const sway = res.deviations.find((d) => d.id === 'swayback_posture')!;
    expect(sway.direction).toBe('posterior_pelvic_shift');
    expect(sway.title).toBe('Posterior pelvic shift');
    // Opposite thresholds (5.0, 9.0, 14.0): 8.0° should be mild (since 5.0 <= 8.0 < 9.0)
    expect(sway.severity).toBe('mild');
  });

  it('handles unilateral & asymmetric knee alignment and back-view knee disagreement check', () => {
    // 1. Unilateral varus_left: bow only left knee (25) outward in front & back
    const uniQuad = makeSyntheticQuad();
    const aspect = uniQuad.front.imageWidth / uniQuad.front.imageHeight;
    // Shift left knee outward (+x in front, -x in back) by 0.025 iso (~15° varus on left, 0° on right)
    uniQuad.front.autoLandmarks[25].x += 0.025 / aspect;
    uniQuad.back.autoLandmarks[25].x -= 0.025 / aspect;
    const uniRes = analyzePosture(uniQuad);
    const uniKnee = uniRes.deviations.find((d) => d.id === 'knee_alignment')!;
    expect(uniKnee.direction).toBe('varus_left');
    expect(uniKnee.title).toBe('Varus knees');
    expect(uniKnee.metricDeg).toBeGreaterThan(10);
    expect(uniKnee.warnings).toEqual([]);

    // 2. Asymmetric: left knee varus >= 3.5°, right knee valgus <= -3.5°
    const asymQuad = makeSyntheticQuad();
    asymQuad.front.autoLandmarks[25].x += 0.015 / aspect; // left varus (+)
    asymQuad.front.autoLandmarks[26].x += 0.015 / aspect; // right valgus (-)
    asymQuad.back.autoLandmarks[25].x -= 0.015 / aspect;
    asymQuad.back.autoLandmarks[26].x -= 0.015 / aspect;
    const asymRes = analyzePosture(asymQuad);
    const asymKnee = asymRes.deviations.find((d) => d.id === 'knee_alignment')!;
    expect(asymKnee.direction).toBe('asymmetric');
    expect(asymKnee.title).toBe('Asymmetric knee alignment');
    expect(asymKnee.absMetricDeg).toBeGreaterThanOrEqual(3.5);

    // 3. Back-view disagreement > 4° warning
    const disagreeQuad = makeSyntheticQuad({ kneeVarusDeg: 6.5 });
    // Reset back knees to neutral while front stays 6.5° varus
    const neutralBack = makeSyntheticQuad().back;
    disagreeQuad.back = neutralBack;
    const disagreeRes = analyzePosture(disagreeQuad);
    const disKnee = disagreeRes.deviations.find((d) => d.id === 'knee_alignment')!;
    expect(disKnee.warnings.some((w) => w.toLowerCase().includes('knee'))).toBe(true);
  });

  it('emits stance_inconsistency warning and handles both far ankles < 0.45 visibility', () => {
    // Opposite lead signs with max(|leadL|, |leadR|) > 0.035
    const quad = makeSyntheticQuad();
    const aspect = quad.left_side.imageWidth / quad.left_side.imageHeight;
    // leadL > 0.05 (shift 28 by -0.025 iso), leadR < -0.05 (shift 27 by +0.025 iso)
    quad.left_side.autoLandmarks[28].x -= 0.025 / aspect;
    quad.right_side.autoLandmarks[27].x += 0.025 / aspect;
    const res = analyzePosture(quad);
    const lower = res.deviations.find((d) => d.id === 'lower_body_rotation')!;
    expect(lower.warnings.some((w) => w.includes('stance_inconsistency'))).toBe(true);

    // Both far ankles vis < 0.45 => lead = 0 + warning
    const lowVisQuad = makeSyntheticQuad({ lowerRotDeg: 14 });
    lowVisQuad.left_side.autoLandmarks[28].visibility = 0.2;
    lowVisQuad.right_side.autoLandmarks[27].visibility = 0.2;
    const lowVisRes = analyzePosture(lowVisQuad);
    const lowVisLower = lowVisRes.deviations.find((d) => d.id === 'lower_body_rotation')!;
    expect(lowVisLower.secondaryMetrics?.ankleStaggerPct).toBe(0);
    expect(lowVisLower.warnings.some((w) => w.toLowerCase().includes('visibility'))).toBe(true);
  });

  it('forces neutral direction to normal severity and 0 deduction when swayback hipFwd gate fails', () => {
    const quad = makeSyntheticQuad();
    const aspect = quad.left_side.imageWidth / quad.left_side.imageHeight;
    // Move shoulder backward without moving hip ahead of ankle => bend > 4°, hipFwd == 0 (< 0.5°)
    quad.left_side.autoLandmarks[11].x += 0.04 / aspect;
    quad.right_side.autoLandmarks[12].x -= 0.04 / aspect;
    const res = analyzePosture(quad);
    const sway = res.deviations.find((d) => d.id === 'swayback_posture')!;
    expect(sway.direction).toBe('neutral');
    expect(sway.severity).toBe('normal');
    expect(sway.detected).toBe(false);
    expect(sway.deduction).toBe(0);
  });

  it('falls back to ears for head_tilt when eye visibility < 0.5 and warns on arm asymmetry', () => {
    const quad = makeSyntheticQuad();
    // Tilt ears by 4°, hide eyes
    const dy = 0.042 * Math.tan((4 * Math.PI) / 180);
    quad.front.autoLandmarks[2].visibility = 0.3;
    quad.front.autoLandmarks[5].visibility = 0.3;
    quad.front.autoLandmarks[7].y -= dy;
    quad.front.autoLandmarks[8].y += dy;
    // Asymmetric elbow bow > 5° on left arm only
    quad.front.autoLandmarks[15].x -= 0.03;

    const res = analyzePosture(quad);
    const head = res.deviations.find((d) => d.id === 'head_tilt')!;
    expect(head.metricDeg).toBeCloseTo(4.0, 1);
    expect(head.direction).toBe('right_tilt');

    const rounded = res.deviations.find((d) => d.id === 'rounded_shoulders')!;
    expect(rounded.warnings.some((w) => w.toLowerCase().includes('asymmetry'))).toBe(true);
  });

  // Review Focus #3: Manual override bypasses 3D worldLandmarks & resets cleanly
  it('disables 3D blending on manual edit for 1:1 monotonic drag and restores exact score on reset', () => {
    const quad = makeSyntheticQuad({ upperRotWorldDeg: 15, upperRot2DDeg: 0 });
    const autoRes = analyzePosture(quad);

    const editedSmall = structuredClone(quad);
    editedSmall.left_side.manualOverrides = {
      11: {
        x: editedSmall.left_side.autoLandmarks[11].x - 0.02,
        y: editedSmall.left_side.autoLandmarks[11].y,
      },
    };
    const editResSmall = analyzePosture(editedSmall);
    const devSmall = editResSmall.deviations.find((d) => d.id === 'upper_body_rotation')!;
    expect(devSmall.usedManualOverrides).toBe(true);

    const editedLarge = structuredClone(quad);
    editedLarge.left_side.manualOverrides = {
      11: {
        x: editedLarge.left_side.autoLandmarks[11].x - 0.04,
        y: editedLarge.left_side.autoLandmarks[11].y,
      },
    };
    const editResLarge = analyzePosture(editedLarge);
    const devLarge = editResLarge.deviations.find((d) => d.id === 'upper_body_rotation')!;
    expect(devLarge.usedManualOverrides).toBe(true);
    expect(devLarge.metricDeg).toBeGreaterThan(devSmall.metricDeg);
    expect(devLarge.metricDeg).toBeGreaterThan(3);

    // Lossless reset
    editedLarge.left_side.manualOverrides = {};
    const resetRes = analyzePosture(editedLarge);
    expect(resetRes.score).toBe(autoRes.score);
    expect(resetRes.deviations.find((d) => d.id === 'upper_body_rotation')!.usedManualOverrides).toBe(false);
  });

  it('disables 3D blending for lower_body_rotation on manual override and warns on 2D/3D disagreement', () => {
    // Opposite sign 2D (+8°) vs 3D (-8°): diff = 16° > 5°
    const disagreeQuad = makeSyntheticQuad({ upperRot2DDeg: 8, upperRotWorldDeg: -8 });
    const disagreeRes = analyzePosture(disagreeQuad);
    const upperDis = disagreeRes.deviations.find((d) => d.id === 'upper_body_rotation')!;
    expect(upperDis.warnings.some((w) => w.includes('2D/3D disagreement'))).toBe(true);

    // Lower body rotation manual override bypasses 3D worldLandmarks & resets cleanly
    const lowerQuad = makeSyntheticQuad({ lowerRotDeg: 0 });
    // Inject 3D hip yaw of +15° while 2D is 0°
    const hipDz = 0.12 * Math.tan((15 * Math.PI) / 180);
    lowerQuad.front.worldLandmarks[23].z = +hipDz;
    lowerQuad.front.worldLandmarks[24].z = -hipDz;
    lowerQuad.back.worldLandmarks[23].z = -hipDz;
    lowerQuad.back.worldLandmarks[24].z = +hipDz;
    const autoLower = analyzePosture(lowerQuad);
    expect(autoLower.deviations.find((d) => d.id === 'lower_body_rotation')!.metricDeg).toBeCloseTo(4.5, 1);

    const editedLower = structuredClone(lowerQuad);
    editedLower.left_side.manualOverrides = {
      28: {
        x: editedLower.left_side.autoLandmarks[28].x - 0.03,
        y: editedLower.left_side.autoLandmarks[28].y,
      },
    };
    const editLowerRes = analyzePosture(editedLower);
    const lowerEdit = editLowerRes.deviations.find((d) => d.id === 'lower_body_rotation')!;
    expect(lowerEdit.usedManualOverrides).toBe(true);
    expect(lowerEdit.metricDeg).toBeGreaterThan(5);

    editedLower.left_side.manualOverrides = {};
    expect(analyzePosture(editedLower).score).toBe(autoLower.score);
  });

  it('detects sagittal rounded shoulders, sub-threshold camera roll (null), and negative roll (-3°)', () => {
    // Sub-1° camera roll -> estimatedRollDeg === null, no warnings
    const tinyRoll = makeSyntheticQuad();
    tinyRoll.front = rotateView2D(tinyRoll.front, 0.5);
    tinyRoll.back = rotateView2D(tinyRoll.back, 0.5);
    const tinyEst = estimateCameraRoll(tinyRoll.front, tinyRoll.back);
    expect(tinyEst.estimatedRollDeg).toBeNull();
    expect(tinyEst.warnings).toEqual([]);

    // Negative -3° roll compensated cleanly
    const negRoll = makeSyntheticQuad();
    negRoll.front = rotateView2D(negRoll.front, -3);
    negRoll.back = rotateView2D(negRoll.back, -3);
    const negRes = analyzePosture(negRoll, { applyRollComp: true });
    expect(negRes.estimatedCameraRollDeg).toBeCloseTo(-3.0, 1);
    expect(Math.abs(negRes.deviations.find((d) => d.id === 'head_tilt')!.metricDeg)).toBeLessThan(0.3);

    // Sagittal protraction rounded shoulders when frontal elbow bow is 0
    const sagQuad = makeSyntheticQuad();
    const aspect = sagQuad.left_side.imageWidth / sagQuad.left_side.imageHeight;
    // Shift shoulders forward by 0.04 iso (~8° protraction) on both side views
    sagQuad.left_side.autoLandmarks[11].x -= 0.04 / aspect;
    sagQuad.right_side.autoLandmarks[12].x += 0.04 / aspect;
    const sagRes = analyzePosture(sagQuad);
    const rounded = sagRes.deviations.find((d) => d.id === 'rounded_shoulders')!;
    expect(rounded.direction).toBe('rounded_forward');
    expect(rounded.metricDeg).toBeGreaterThan(7);
  });

  // Review Focus #4: Zero-length degenerate segments never produce NaN/Infinity
  it('guards degenerate overlapping landmarks against NaN or Infinity', () => {
    const quad = makeSyntheticQuad();
    for (const v of Object.values(quad)) {
      v.autoLandmarks = v.autoLandmarks.map(() => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
      v.worldLandmarks = v.worldLandmarks.map(() => ({ x: 0, y: 0, z: 0, visibility: 1 }));
    }
    const res = analyzePosture(quad);
    expect(Number.isFinite(res.score)).toBe(true);
    for (const d of res.deviations) {
      expect(Number.isFinite(d.metricDeg)).toBe(true);
      expect(Number.isFinite(d.absMetricDeg)).toBe(true);
      expect(Number.isFinite(d.deduction)).toBe(true);
      if (d.secondaryMetrics) {
        for (const val of Object.values(d.secondaryMetrics)) {
          expect(Number.isFinite(val)).toBe(true);
        }
      }
    }
  });
});

describe('compareAssessments', () => {
  it('computes scoreDelta, deviationsCountDelta, and improved/unchanged/worsened with ±0.5° deadband', () => {
    const a = analyzePosture(
      makeSyntheticQuad({ forwardHeadDeg: 16, headTiltDeg: 3.0, shoulderImbDeg: 2.0 }),
    );
    const b = analyzePosture(
      makeSyntheticQuad({ forwardHeadDeg: 10, headTiltDeg: 3.2, shoulderImbDeg: 4.0 }),
    );
    const diff = compareAssessments(
      { overallScore: a.score, deviationsCount: a.deviationsCount, deviations: a.deviations },
      { overallScore: b.score, deviationsCount: b.deviationsCount, deviations: b.deviations },
    );
    expect(diff.scoreDelta).toBeCloseTo(b.score - a.score, 1);
    expect(diff.deviationsCountDelta).toBe(b.deviationsCount - a.deviationsCount);
    expect(diff.deviations).toHaveLength(10);
    expect(diff.deviations.find((d) => d.id === 'forward_head')!.status).toBe('improved');
    expect(diff.deviations.find((d) => d.id === 'head_tilt')!.status).toBe('unchanged');
    expect(diff.deviations.find((d) => d.id === 'shoulder_imbalance')!.status).toBe('worsened');
  });

  it('respects exact ±0.5° deadband boundaries', () => {
    const base = analyzePosture(
      makeSyntheticQuad({ forwardHeadDeg: 12.0, headTiltDeg: 4.0, shoulderImbDeg: 3.0, hipImbDeg: 3.0 }),
    );
    const follow = analyzePosture(
      makeSyntheticQuad({ forwardHeadDeg: 11.5, headTiltDeg: 4.5, shoulderImbDeg: 2.6, hipImbDeg: 3.4 }),
    );
    const diff = compareAssessments(
      { overallScore: base.score, deviationsCount: base.deviationsCount, deviations: base.deviations },
      { overallScore: follow.score, deviationsCount: follow.deviationsCount, deviations: follow.deviations },
    );
    expect(diff.deviations.find((d) => d.id === 'forward_head')!.status).toBe('improved');
    expect(diff.deviations.find((d) => d.id === 'head_tilt')!.status).toBe('worsened');
    expect(diff.deviations.find((d) => d.id === 'shoulder_imbalance')!.status).toBe('unchanged');
    expect(diff.deviations.find((d) => d.id === 'hip_imbalance')!.status).toBe('unchanged');
  });
});

describe('overlays & static educational copy', () => {
  it('exports exact PDF-matching OVERLAY_STYLE tokens and builds primitives for all 10 deviations', () => {
    expect(OVERLAY_STYLE).toEqual({
      dashDark: '#1F2937',
      dashLight: '#FFFFFF',
      segmentColor: '#EF4444',
      dotFill: '#FACC15',
      dotStroke: '#CA8A04',
    });

    const quad = makeSyntheticQuad();
    const res = analyzePosture(quad);
    for (const d of res.deviations) {
      const built = buildDeviationOverlays(
        d.id,
        d.direction,
        d.primaryView,
        quad[d.primaryView].autoLandmarks,
      );
      expect(built.length).toBeGreaterThan(0);
    }
  });

  it('provides distinct educational copy for valgus, retracted, and posterior_pelvic_shift + verbatim disclaimer', () => {
    expect(NON_DIAGNOSTIC_DISCLAIMER).toBe(
      'This report describes what the camera measured. It is not a medical diagnosis.',
    );

    const varus = getEducationalCopy('knee_alignment', 'varus');
    const valgus = getEducationalCopy('knee_alignment', 'valgus');
    expect(varus.effects).not.toEqual(valgus.effects);
    expect(valgus.effects.length).toBeGreaterThan(0);
    expect(valgus.causes.length).toBeGreaterThan(0);

    const fhpFwd = getEducationalCopy('forward_head', 'forward');
    const fhpRet = getEducationalCopy('forward_head', 'retracted');
    expect(fhpFwd.effects).not.toEqual(fhpRet.effects);

    const sway = getEducationalCopy('swayback_posture', 'swayback');
    const post = getEducationalCopy('swayback_posture', 'posterior_pelvic_shift');
    expect(sway.effects).not.toEqual(post.effects);

    for (const id of CANONICAL_DEVIATION_IDS) {
      const entry = getEducationalCopy(id, 'neutral');
      expect(entry.effects.length).toBeGreaterThan(0);
      expect(entry.causes.length).toBeGreaterThan(0);
    }
  });
});
