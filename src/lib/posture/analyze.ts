import {
  atan2Deg,
  clamp,
  cross2D,
  dot2D,
  EPSILON,
  midPoint,
  resolveEffectiveLandmarks,
  round1,
  sub2D,
  toIsotropic,
} from './geometry';
import type { Point2D } from './geometry';
import { buildDeviationOverlays } from './overlays';
import {
  classifySeverity,
  computeOverallScore,
  DEVIATION_THRESHOLDS,
  DEVIATION_WEIGHTS,
  POSTERIOR_PELVIC_SHIFT_THRESHOLDS,
  severityIntensity,
} from './thresholds';
import type {
  DeviationId,
  DeviationResult,
  LandmarkIndex,
  NormalizedPoint,
  PostureAnalysisResult,
  Severity,
  ViewPoseRecord,
  ViewType,
  WorldPoint,
} from './types';

export interface CameraRollEstimate {
  estimatedRollDeg: number | null;
  rollSh: number;
  rollHip: number;
  rollLean: number;
  isConsistent: boolean;
  warnings: string[];
}

interface ResolvedView {
  record: ViewPoseRecord;
  aspect: number;
  lm: NormalizedPoint[];
  iso: Point2D[];
  world: WorldPoint[];
}

function resolveView(record: ViewPoseRecord): ResolvedView {
  const aspect =
    Number.isFinite(record.imageWidth) &&
    Number.isFinite(record.imageHeight) &&
    record.imageWidth > 0 &&
    record.imageHeight > 0
      ? record.imageWidth / record.imageHeight
      : 1;
  const lm = resolveEffectiveLandmarks(record);
  const iso = lm.map((p) => toIsotropic(p, aspect));
  return {
    record,
    aspect,
    lm,
    iso,
    world: record.worldLandmarks,
  };
}

function isoAt(view: ResolvedView, idx: LandmarkIndex): Point2D {
  return view.iso[idx] ?? { x: 0.5 * view.aspect, y: 0.5 };
}

function worldAt(view: ResolvedView, idx: LandmarkIndex): WorldPoint {
  return view.world[idx] ?? { x: 0, y: 0, z: 0, visibility: 0 };
}

function hasManualOverride(
  record: ViewPoseRecord,
  indices: readonly LandmarkIndex[],
): boolean {
  const overrides = record.manualOverrides;
  if (!overrides) return false;
  return indices.some((idx) => {
    const ov = overrides[idx];
    return ov !== undefined && Number.isFinite(ov.x) && Number.isFinite(ov.y);
  });
}

function normalizeZero(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Object.is(v, -0) || Math.abs(v) < 1e-12 ? 0 : v;
}

function computeFrontBackSignals(front: ResolvedView, back: ResolvedView) {
  const sFront = atan2Deg(
    isoAt(front, 12).y - isoAt(front, 11).y,
    Math.abs(isoAt(front, 11).x - isoAt(front, 12).x),
  );
  const sBack = atan2Deg(
    isoAt(back, 12).y - isoAt(back, 11).y,
    Math.abs(isoAt(back, 11).x - isoAt(back, 12).x),
  );
  const hFront = atan2Deg(
    isoAt(front, 24).y - isoAt(front, 23).y,
    Math.abs(isoAt(front, 23).x - isoAt(front, 24).x),
  );
  const hBack = atan2Deg(
    isoAt(back, 24).y - isoAt(back, 23).y,
    Math.abs(isoAt(back, 23).x - isoAt(back, 24).x),
  );

  const midShF = midPoint(isoAt(front, 11), isoAt(front, 12));
  const midHipF = midPoint(isoAt(front, 23), isoAt(front, 24));
  const midShB = midPoint(isoAt(back, 11), isoAt(back, 12));
  const midHipB = midPoint(isoAt(back, 23), isoAt(back, 24));

  const leanF = atan2Deg(midHipF.x - midShF.x, midHipF.y - midShF.y);
  const leanB = atan2Deg(midShB.x - midHipB.x, midHipB.y - midShB.y);

  return { sFront, sBack, hFront, hBack, leanF, leanB, midShF, midHipF, midShB, midHipB };
}

/**
 * Estimate fixed-tripod coronal camera roll from front and back views per Spec §6.3.
 */
export function estimateCameraRoll(
  front: ViewPoseRecord,
  back: ViewPoseRecord,
): CameraRollEstimate {
  const f = resolveView(front);
  const b = resolveView(back);
  const { sFront, sBack, hFront, hBack, leanF, leanB } = computeFrontBackSignals(f, b);

  const rollSh = (sFront - sBack) / 2;
  const rollHip = (hFront - hBack) / 2;
  const rollLean = (leanF - leanB) / 2;

  const pairSpread = Math.max(
    Math.abs(rollSh - rollHip),
    Math.abs(rollSh - rollLean),
    Math.abs(rollHip - rollLean),
  );
  const isConsistent = pairSpread <= 1.2;
  const rEst = (rollSh + rollHip + rollLean) / 3;
  const warnings: string[] = [];

  let estimatedRollDeg: number | null = null;
  if (isConsistent && Math.abs(rEst) >= 1.0) {
    estimatedRollDeg = round1(rEst);
    warnings.push(
      `Camera appears tilted ~${Math.abs(estimatedRollDeg).toFixed(1)}°; front/back tilt auto-compensated`,
    );
  } else if (!isConsistent) {
    const maxDiff = Math.max(
      Math.abs(sFront - sBack),
      Math.abs(hFront - hBack),
      Math.abs(leanF - leanB),
    );
    if (maxDiff > 3.5) {
      warnings.push('Camera angle or stance shifted between front and back photos');
    }
  }

  return {
    estimatedRollDeg,
    rollSh: normalizeZero(rollSh),
    rollHip: normalizeZero(rollHip),
    rollLean: normalizeZero(rollLean),
    isConsistent,
    warnings,
  };
}

function finalizeDeviation(params: {
  id: DeviationId;
  orderIndex: number;
  title: string;
  direction: string;
  rawDeg: number;
  thresholds: { readonly t0: number; readonly t1: number; readonly t2: number };
  findingText: string;
  primaryView: ViewType;
  primaryLm: NormalizedPoint[];
  secondaryMetrics: Record<string, number> | null;
  warnings: string[];
  usedManualOverrides: boolean;
}): DeviationResult {
  const metricDeg = normalizeZero(params.rawDeg);
  const absMetricDeg = Math.abs(metricDeg);
  const weight = DEVIATION_WEIGHTS[params.id];

  let severity: Severity;
  let detected: boolean;
  let deduction: number;

  if (params.direction === 'neutral') {
    severity = 'normal';
    detected = false;
    deduction = 0;
  } else {
    severity = classifySeverity(
      absMetricDeg,
      params.thresholds.t0,
      params.thresholds.t1,
      params.thresholds.t2,
    );
    detected = severity !== 'normal';
    const intensity = severityIntensity(
      absMetricDeg,
      params.thresholds.t0,
      params.thresholds.t1,
      params.thresholds.t2,
    );
    deduction = detected ? weight * intensity : 0;
  }

  return {
    id: params.id,
    orderIndex: params.orderIndex,
    title: params.title,
    severity,
    detected,
    direction: params.direction,
    metricDeg,
    absMetricDeg,
    secondaryMetrics: params.secondaryMetrics,
    weight,
    deduction: normalizeZero(deduction),
    findingText: params.findingText,
    primaryView: params.primaryView,
    overlays: buildDeviationOverlays(params.id, params.direction, params.primaryView, params.primaryLm),
    warnings: params.warnings,
    usedManualOverrides: params.usedManualOverrides,
  };
}

/**
 * Run all 10 deterministic biomechanical posture checks, camera roll compensation,
 * C0 scoring, and overlay generation per Spec §6.3–§6.5.
 */
export function analyzePosture(
  views: Record<ViewType, ViewPoseRecord>,
  opts?: { applyRollComp?: boolean },
): PostureAnalysisResult {
  const applyRollComp = opts?.applyRollComp !== false;

  const front = resolveView(views.front);
  const back = resolveView(views.back);
  const leftSide = resolveView(views.left_side);
  const rightSide = resolveView(views.right_side);

  const viewMap: Record<ViewType, ResolvedView> = {
    front,
    back,
    left_side: leftSide,
    right_side: rightSide,
  };

  const signals = computeFrontBackSignals(front, back);
  const roll = estimateCameraRoll(views.front, views.back);
  const rawRollEst = (roll.rollSh + roll.rollHip + roll.rollLean) / 3;
  const globalWarnings: string[] = [...roll.warnings];

  // Shared helpers (guarded >= EPSILON)
  const midHipLs = midPoint(isoAt(leftSide, 23), isoAt(leftSide, 24));
  const midHipRs = midPoint(isoAt(rightSide, 23), isoAt(rightSide, 24));
  const midAnkleLs = midPoint(isoAt(leftSide, 27), isoAt(leftSide, 28));
  const midAnkleRs = midPoint(isoAt(rightSide, 27), isoAt(rightSide, 28));
  const midAnkleF = midPoint(isoAt(front, 27), isoAt(front, 28));

  const hTorsoLs = Math.max(Math.abs(midHipLs.y - isoAt(leftSide, 11).y), EPSILON);
  const hTorsoRs = Math.max(Math.abs(midHipRs.y - isoAt(rightSide, 12).y), EPSILON);
  const hTorsoF = Math.max(Math.abs(signals.midHipF.y - signals.midShF.y), EPSILON);

  const legLenLs = Math.max(Math.abs(midAnkleLs.y - midHipLs.y), EPSILON);
  const legLenRs = Math.max(Math.abs(midAnkleRs.y - midHipRs.y), EPSILON);
  const legLenF = Math.max(Math.abs(midAnkleF.y - signals.midHipF.y), EPSILON);

  const deviations: DeviationResult[] = [];

  // 1. Upper body rotation
  {
    const usedManual =
      hasManualOverride(views.left_side, [11, 23, 24]) ||
      hasManualOverride(views.right_side, [12, 23, 24]) ||
      hasManualOverride(views.front, [11, 12, 23, 24]) ||
      hasManualOverride(views.back, [11, 12, 23, 24]);

    const rL = -(isoAt(leftSide, 11).x - midHipLs.x) / hTorsoLs;
    const rR = +(isoAt(rightSide, 12).x - midHipRs.x) / hTorsoRs;
    const k = clamp(Math.abs(isoAt(front, 11).x - isoAt(front, 12).x) / hTorsoF, 0.45, 1.0);
    const deg2D = (Math.asin(clamp((rL - rR) / k, -1, 1)) * 180) / Math.PI;

    const twF =
      atan2Deg(
        worldAt(front, 12).z - worldAt(front, 11).z,
        Math.abs(worldAt(front, 11).x - worldAt(front, 12).x),
      ) -
      atan2Deg(
        worldAt(front, 24).z - worldAt(front, 23).z,
        Math.abs(worldAt(front, 23).x - worldAt(front, 24).x),
      );
    const twB =
      atan2Deg(
        worldAt(back, 11).z - worldAt(back, 12).z,
        Math.abs(worldAt(back, 11).x - worldAt(back, 12).x),
      ) -
      atan2Deg(
        worldAt(back, 23).z - worldAt(back, 24).z,
        Math.abs(worldAt(back, 23).x - worldAt(back, 24).x),
      );
    const deg3D = (twF + twB) / 2;

    const rawDeg = usedManual ? deg2D : 0.6 * deg2D + 0.4 * deg3D;
    const warnings: string[] = [];
    if (!usedManual && deg2D * deg3D < 0 && Math.abs(deg2D - deg3D) > 5) {
      warnings.push('2D/3D disagreement: 2D and 3D upper body rotation estimates disagree (>5°)');
    }

    const th = DEVIATION_THRESHOLDS.upper_body_rotation;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction =
      sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'left_forward' : 'right_forward';
    const findingText =
      direction === 'left_forward'
        ? 'Your body is rotated (twisted) with your left side forward.'
        : direction === 'right_forward'
          ? 'Your body is rotated (twisted) with your right side forward.'
          : 'Your upper body rotational alignment is within normal range.';
    const primaryView: ViewType = rawDeg >= 0 ? 'left_side' : 'right_side';

    deviations.push(
      finalizeDeviation({
        id: 'upper_body_rotation',
        orderIndex: 1,
        title: 'Upper body rotation',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView,
        primaryLm: viewMap[primaryView].lm,
        secondaryMetrics: { deg2D: round1(deg2D), deg3D: round1(deg3D) },
        warnings,
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 2. Lower body rotation
  {
    const usedManual =
      hasManualOverride(views.left_side, [23, 24, 27, 28]) ||
      hasManualOverride(views.right_side, [23, 24, 27, 28]) ||
      hasManualOverride(views.front, [23, 24, 27, 28]) ||
      hasManualOverride(views.back, [23, 24]);

    const leadL = (isoAt(leftSide, 27).x - isoAt(leftSide, 28).x) / legLenLs;
    const leadR = (isoAt(rightSide, 28).x - isoAt(rightSide, 27).x) / legLenRs;

    const leftFarVis =
      (leftSide.lm[28]?.visibility ?? 1) >= 0.45 || hasManualOverride(views.left_side, [28]);
    const rightFarVis =
      (rightSide.lm[27]?.visibility ?? 1) >= 0.45 || hasManualOverride(views.right_side, [27]);

    const warnings: string[] = [];
    let lead = 0;
    if (leftFarVis && rightFarVis) {
      lead = (leadL + leadR) / 2;
      if (leadL * leadR < 0 && Math.max(Math.abs(leadL), Math.abs(leadR)) > 0.035) {
        const msg =
          'stance_inconsistency: Foot stance shifted between left and right side photos';
        warnings.push(msg);
        globalWarnings.push(msg);
      }
    } else if (leftFarVis) {
      lead = leadL;
    } else if (rightFarVis) {
      lead = leadR;
    } else {
      lead = 0;
      warnings.push('Far ankle visibility is below 0.45 on both side views; 2D foot stagger set to 0');
    }

    const wHipR = clamp(Math.abs(isoAt(front, 23).x - isoAt(front, 24).x) / legLenF, 0.16, 0.34);
    const deg2D = atan2Deg(lead, wHipR);

    const hyF = atan2Deg(
      worldAt(front, 23).z - worldAt(front, 24).z,
      Math.abs(worldAt(front, 23).x - worldAt(front, 24).x),
    );
    const hyB = atan2Deg(
      worldAt(back, 24).z - worldAt(back, 23).z,
      Math.abs(worldAt(back, 23).x - worldAt(back, 24).x),
    );
    const deg3D = (hyF + hyB) / 2;

    const rawDeg = usedManual ? deg2D : 0.7 * deg2D + 0.3 * deg3D;
    if (!usedManual && deg2D * deg3D < 0 && Math.abs(deg2D - deg3D) > 5) {
      warnings.push('2D/3D disagreement: 2D and 3D lower body rotation estimates disagree (>5°)');
    }

    const th = DEVIATION_THRESHOLDS.lower_body_rotation;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction =
      sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'right_forward' : 'left_forward';
    const findingText =
      direction === 'right_forward'
        ? 'Your right foot is ahead of your left foot. This indicates that your pelvis is rotated with your right side forward.'
        : direction === 'left_forward'
          ? 'Your left foot is ahead of your right foot. This indicates that your pelvis is rotated with your left side forward.'
          : 'Your lower body and pelvic rotation are within normal range.';
    const primaryView: ViewType = rawDeg >= 0 ? 'right_side' : 'left_side';

    deviations.push(
      finalizeDeviation({
        id: 'lower_body_rotation',
        orderIndex: 2,
        title: 'Lower body rotation',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView,
        primaryLm: viewMap[primaryView].lm,
        secondaryMetrics: {
          ankleStaggerPct: round1(Math.abs(lead) * 100),
          deg2D: round1(deg2D),
          deg3D: round1(deg3D),
        },
        warnings,
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 3. Thoracic misalignment
  {
    const usedManual =
      hasManualOverride(views.front, [11, 12, 23, 24]) ||
      hasManualOverride(views.back, [11, 12, 23, 24]);
    const rawDeg = (signals.leanF + signals.leanB) / 2;
    const th = DEVIATION_THRESHOLDS.thoracic_misalignment;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'right_lean' : 'left_lean';
    const findingText =
      direction === 'right_lean'
        ? 'Your upper body is leaning to your right.'
        : direction === 'left_lean'
          ? 'Your upper body is leaning to your left.'
          : 'Your thoracic lateral alignment is within normal range.';

    deviations.push(
      finalizeDeviation({
        id: 'thoracic_misalignment',
        orderIndex: 3,
        title: 'Thoracic misalignment',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView: 'front',
        primaryLm: front.lm,
        secondaryMetrics: { leanFront: round1(signals.leanF), leanBack: round1(signals.leanB) },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 4. Head tilt
  {
    const eyeManual = hasManualOverride(views.front, [2, 5]);
    const useEyes =
      eyeManual || ((front.lm[2]?.visibility ?? 1) >= 0.5 && (front.lm[5]?.visibility ?? 1) >= 0.5);
    const leftIdx: LandmarkIndex = useEyes ? 2 : 7;
    const rightIdx: LandmarkIndex = useEyes ? 5 : 8;
    const usedManual = hasManualOverride(views.front, [leftIdx, rightIdx]);

    const raw = atan2Deg(
      isoAt(front, rightIdx).y - isoAt(front, leftIdx).y,
      Math.abs(isoAt(front, leftIdx).x - isoAt(front, rightIdx).x),
    );
    const rollApplied = applyRollComp && roll.estimatedRollDeg !== null ? rawRollEst : 0;
    const rawDeg = raw - rollApplied;

    const th = DEVIATION_THRESHOLDS.head_tilt;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'right_tilt' : 'left_tilt';
    const findingText =
      direction === 'right_tilt'
        ? 'Your left eye is higher than your right eye. This means that your head is tilted to your right side.'
        : direction === 'left_tilt'
          ? 'Your right eye is higher than your left eye. This means that your head is tilted to your left side.'
          : 'Your head tilt is within normal range.';

    deviations.push(
      finalizeDeviation({
        id: 'head_tilt',
        orderIndex: 4,
        title: 'Head tilt',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView: 'front',
        primaryLm: front.lm,
        secondaryMetrics: {
          rawHeadTiltDeg: round1(raw),
          rollCompensationDeg: round1(rollApplied),
        },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 5. Rounded shoulders
  {
    const usedManual =
      hasManualOverride(views.front, [11, 12, 13, 14, 15, 16]) ||
      hasManualOverride(views.left_side, [11, 23]) ||
      hasManualOverride(views.right_side, [12, 24]);

    const uL = sub2D(isoAt(front, 13), isoAt(front, 11));
    const vL = sub2D(isoAt(front, 15), isoAt(front, 13));
    const bowL = atan2Deg(+cross2D(uL, vL), dot2D(uL, vL));

    const uR = sub2D(isoAt(front, 14), isoAt(front, 12));
    const vR = sub2D(isoAt(front, 16), isoAt(front, 14));
    const bowR = atan2Deg(-cross2D(uR, vR), dot2D(uR, vR));
    const avgBow = (bowL + bowR) / 2;

    const shL = atan2Deg(
      -(isoAt(leftSide, 11).x - isoAt(leftSide, 23).x),
      isoAt(leftSide, 23).y - isoAt(leftSide, 11).y,
    );
    const shR = atan2Deg(
      +(isoAt(rightSide, 12).x - isoAt(rightSide, 24).x),
      isoAt(rightSide, 24).y - isoAt(rightSide, 12).y,
    );
    const sag = (shL + shR) / 2;

    const rawDeg = Math.max(0, avgBow, sag);
    const warnings: string[] = [];
    if (Math.abs(bowL - bowR) > 5) {
      warnings.push('Arm asymmetry detected between left and right elbow bow (>5°)');
    }

    const th = DEVIATION_THRESHOLDS.rounded_shoulders;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : 'rounded_forward';
    const findingText =
      direction === 'rounded_forward'
        ? 'Your shoulders are rounded forward (Rounded Shoulder Posture).'
        : 'Your shoulder alignment is within normal range.';

    deviations.push(
      finalizeDeviation({
        id: 'rounded_shoulders',
        orderIndex: 5,
        title: 'Rounded shoulders',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView: 'front',
        primaryLm: front.lm,
        secondaryMetrics: {
          bowL: round1(bowL),
          bowR: round1(bowR),
          avgBow: round1(avgBow),
          sagittalProtraction: round1(sag),
        },
        warnings,
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 6. Forward head position
  {
    const usedManual =
      hasManualOverride(views.left_side, [7, 11]) || hasManualOverride(views.right_side, [8, 12]);

    const fhpL = atan2Deg(
      -(isoAt(leftSide, 7).x - isoAt(leftSide, 11).x),
      isoAt(leftSide, 11).y - isoAt(leftSide, 7).y,
    );
    const fhpR = atan2Deg(
      +(isoAt(rightSide, 8).x - isoAt(rightSide, 12).x),
      isoAt(rightSide, 12).y - isoAt(rightSide, 8).y,
    );
    const rawDeg = (fhpL + fhpR) / 2;

    const th = DEVIATION_THRESHOLDS.forward_head;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'forward' : 'retracted';
    const findingText =
      direction === 'forward'
        ? 'Your head leans forward ahead of your shoulders (Forward Head Posture).'
        : direction === 'retracted'
          ? 'Your head sits behind your shoulder line.'
          : 'Your head position over your shoulders is within normal range.';
    const primaryView: ViewType = Math.abs(fhpL) >= Math.abs(fhpR) ? 'left_side' : 'right_side';

    deviations.push(
      finalizeDeviation({
        id: 'forward_head',
        orderIndex: 6,
        title: 'Forward head position',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView,
        primaryLm: viewMap[primaryView].lm,
        secondaryMetrics: { fhpL: round1(fhpL), fhpR: round1(fhpR) },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 7. Shoulder imbalance
  {
    const usedManual =
      hasManualOverride(views.front, [11, 12]) || hasManualOverride(views.back, [11, 12]);
    const rawDeg = (signals.sFront + signals.sBack) / 2;
    const th = DEVIATION_THRESHOLDS.shoulder_imbalance;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'left_higher' : 'right_higher';
    const findingText =
      direction === 'left_higher'
        ? 'Your left shoulder is higher than your right shoulder.'
        : direction === 'right_higher'
          ? 'Your right shoulder is higher than your left shoulder.'
          : 'Your shoulders are level within normal range.';

    deviations.push(
      finalizeDeviation({
        id: 'shoulder_imbalance',
        orderIndex: 7,
        title: 'Shoulder imbalance',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView: 'back',
        primaryLm: back.lm,
        secondaryMetrics: { frontDeg: round1(signals.sFront), backDeg: round1(signals.sBack) },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 8. Hip imbalance
  {
    const usedManual =
      hasManualOverride(views.front, [23, 24]) || hasManualOverride(views.back, [23, 24]);
    const rawDeg = (signals.hFront + signals.hBack) / 2;
    const th = DEVIATION_THRESHOLDS.hip_imbalance;
    const sev = classifySeverity(Math.abs(rawDeg), th.t0, th.t1, th.t2);
    const direction = sev === 'normal' ? 'neutral' : rawDeg >= 0 ? 'left_higher' : 'right_higher';
    const findingText =
      direction === 'left_higher'
        ? 'Your left hip is higher than your right hip.'
        : direction === 'right_higher'
          ? 'Your right hip is higher than your left hip.'
          : 'Your hips are level within normal range.';

    deviations.push(
      finalizeDeviation({
        id: 'hip_imbalance',
        orderIndex: 8,
        title: 'Hip imbalance',
        direction,
        rawDeg,
        thresholds: th,
        findingText,
        primaryView: 'back',
        primaryLm: back.lm,
        secondaryMetrics: { frontDeg: round1(signals.hFront), backDeg: round1(signals.hBack) },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 9. Knee alignment (Varus / Valgus / Unilateral / Asymmetric + back-view check)
  {
    const usedManual =
      hasManualOverride(views.front, [23, 24, 25, 26, 27, 28]) ||
      hasManualOverride(views.back, [23, 24, 25, 26, 27, 28]);

    const uL = sub2D(isoAt(front, 25), isoAt(front, 23));
    const vL = sub2D(isoAt(front, 27), isoAt(front, 25));
    const varusL = atan2Deg(+cross2D(uL, vL), dot2D(uL, vL));

    const uR = sub2D(isoAt(front, 26), isoAt(front, 24));
    const vR = sub2D(isoAt(front, 28), isoAt(front, 26));
    const varusR = atan2Deg(-cross2D(uR, vR), dot2D(uR, vR));
    const avgFront = (varusL + varusR) / 2;

    // Back-view sanity check (flipped x-orientation)
    const uLb = sub2D(isoAt(back, 25), isoAt(back, 23));
    const vLb = sub2D(isoAt(back, 27), isoAt(back, 25));
    const varusLb = atan2Deg(-cross2D(uLb, vLb), dot2D(uLb, vLb));

    const uRb = sub2D(isoAt(back, 26), isoAt(back, 24));
    const vRb = sub2D(isoAt(back, 28), isoAt(back, 26));
    const varusRb = atan2Deg(+cross2D(uRb, vRb), dot2D(uRb, vRb));
    const avgBack = (varusLb + varusRb) / 2;

    const warnings: string[] = [];
    if (Math.abs(avgFront - avgBack) > 4) {
      warnings.push('Front/back knee alignment disagreement (>4°)');
    }

    let direction = 'neutral';
    let title = 'Knee alignment';
    let findingText = 'Your knee alignment is within normal range.';
    let rawDeg = avgFront;

    if (varusL * varusR < 0 && Math.abs(varusL) >= 3.5 && Math.abs(varusR) >= 3.5) {
      direction = 'asymmetric';
      title = 'Asymmetric knee alignment';
      findingText =
        'Your knees show opposite alignment patterns between your left and right sides (asymmetric knee alignment).';
      rawDeg = Math.abs(varusL) >= Math.abs(varusR) ? varusL : varusR;
    } else if (varusL * varusR > 0 && Math.abs(avgFront) >= 3.0) {
      if (avgFront > 0) {
        direction = 'varus';
        title = 'Varus knees';
        findingText = 'Your knees bow outwards (Varus Knees or Bow Legs).';
      } else {
        direction = 'valgus';
        title = 'Valgus knees';
        findingText = 'Your knees angle inwards (Valgus Knees or Knock Knees).';
      }
      rawDeg = avgFront;
    } else if (Math.abs(varusL) >= 3.5 || Math.abs(varusR) >= 3.5) {
      const leftDominant = Math.abs(varusL) >= Math.abs(varusR);
      const domVal = leftDominant ? varusL : varusR;
      rawDeg = domVal;
      if (domVal > 0) {
        direction = leftDominant ? 'varus_left' : 'varus_right';
        title = 'Varus knees';
        findingText = leftDominant
          ? 'Your left knee bows outwards (unilateral Varus alignment).'
          : 'Your right knee bows outwards (unilateral Varus alignment).';
      } else {
        direction = leftDominant ? 'valgus_left' : 'valgus_right';
        title = 'Valgus knees';
        findingText = leftDominant
          ? 'Your left knee angles inwards (unilateral Valgus alignment).'
          : 'Your right knee angles inwards (unilateral Valgus alignment).';
      }
    }

    deviations.push(
      finalizeDeviation({
        id: 'knee_alignment',
        orderIndex: 9,
        title,
        direction,
        rawDeg,
        thresholds: DEVIATION_THRESHOLDS.knee_alignment,
        findingText,
        primaryView: 'front',
        primaryLm: front.lm,
        secondaryMetrics: {
          varusL: round1(varusL),
          varusR: round1(varusR),
          avgBack: round1(avgBack),
        },
        warnings,
        usedManualOverrides: usedManual,
      }),
    );
  }

  // 10. Swayback posture / Posterior pelvic shift
  {
    const usedManual =
      hasManualOverride(views.left_side, [11, 23, 27]) ||
      hasManualOverride(views.right_side, [12, 24, 28]);

    const uL = sub2D(isoAt(leftSide, 23), isoAt(leftSide, 11));
    const vL = sub2D(isoAt(leftSide, 27), isoAt(leftSide, 23));
    const bendL = atan2Deg(-1 * cross2D(uL, vL), dot2D(uL, vL));
    const hipFwdL = atan2Deg(
      -1 * (isoAt(leftSide, 23).x - isoAt(leftSide, 27).x),
      isoAt(leftSide, 27).y - isoAt(leftSide, 23).y,
    );

    const uR = sub2D(isoAt(rightSide, 24), isoAt(rightSide, 12));
    const vR = sub2D(isoAt(rightSide, 28), isoAt(rightSide, 24));
    const bendR = atan2Deg(+1 * cross2D(uR, vR), dot2D(uR, vR));
    const hipFwdR = atan2Deg(
      +1 * (isoAt(rightSide, 24).x - isoAt(rightSide, 28).x),
      isoAt(rightSide, 28).y - isoAt(rightSide, 24).y,
    );

    const rawDeg = (bendL + bendR) / 2;
    const hipFwdAvg = (hipFwdL + hipFwdR) / 2;

    let direction = 'neutral';
    let title = 'Swayback posture';
    let thresholds = DEVIATION_THRESHOLDS.swayback_posture;
    let findingText = 'Your sagittal pelvic alignment is within normal range.';

    if (rawDeg >= 4.0 && hipFwdAvg >= 0.5) {
      direction = 'swayback';
      title = 'Swayback posture';
      thresholds = DEVIATION_THRESHOLDS.swayback_posture;
      findingText =
        'Your pelvis is shifted forward, ahead of your shoulders and ankles, creating a swayback posture.';
    } else if (rawDeg <= -5.0 && hipFwdAvg <= -1.0) {
      direction = 'posterior_pelvic_shift';
      title = 'Posterior pelvic shift';
      thresholds = POSTERIOR_PELVIC_SHIFT_THRESHOLDS;
      findingText =
        'Your pelvis sits behind your shoulder-to-ankle line with a forward trunk lean.';
    }

    const primaryView: ViewType = Math.abs(bendL) >= Math.abs(bendR) ? 'left_side' : 'right_side';

    deviations.push(
      finalizeDeviation({
        id: 'swayback_posture',
        orderIndex: 10,
        title,
        direction,
        rawDeg,
        thresholds,
        findingText,
        primaryView,
        primaryLm: viewMap[primaryView].lm,
        secondaryMetrics: {
          bendL: round1(bendL),
          bendR: round1(bendR),
          hipFwdAvg: round1(hipFwdAvg),
        },
        warnings: [],
        usedManualOverrides: usedManual,
      }),
    );
  }

  const score = computeOverallScore(
    deviations.map((d) => ({ weight: d.weight, deduction: d.deduction })),
  );
  const deviationsCount = deviations.filter((d) => d.detected).length;

  return {
    score,
    deviationsCount,
    estimatedCameraRollDeg: roll.estimatedRollDeg,
    globalWarnings,
    deviations,
    analysisVersion: '1.0',
  };
}
