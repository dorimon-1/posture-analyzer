import { fromIsotropic, toIsotropic } from '../geometry';
import type { NormalizedPoint, ViewPoseRecord, ViewType, WorldPoint } from '../types';

export interface SyntheticViewOptions {
  width?: number;
  height?: number;
}

export interface SyntheticQuadOptions {
  width?: number;
  height?: number;
  upperRotDeg?: number;
  upperRotWorldDeg?: number;
  upperRot2DDeg?: number;
  lowerRotDeg?: number;
  thoracicLeanDeg?: number;
  headTiltDeg?: number;
  roundedShDeg?: number;
  forwardHeadDeg?: number;
  shoulderImbDeg?: number;
  hipImbDeg?: number;
  kneeVarusDeg?: number;
  swaybackDeg?: number;
}

const DEG2RAD = Math.PI / 180;

// Neutral standing vertical coordinates (normalized y, identical in isotropic space)
const Y_EYE = 0.14;
const Y_EAR = 0.15;
const Y_NOSE = 0.155;
const Y_MOUTH = 0.18;
const Y_SH = 0.25;
const Y_ELBOW = 0.39;
const Y_WRIST = 0.52;
const Y_HIP = 0.53;
const Y_KNEE = 0.72;
const Y_ANKLE = 0.90;
const Y_HEEL = 0.92;
const Y_FOOT = 0.93;

const TORSO_LEN = Y_HIP - Y_SH; // 0.28
const LEG_LEN = Y_ANKLE - Y_HIP; // 0.37
const SH_HALF = 0.09; // isotropic half-width (2*0.09 / 0.28 = 0.643)
const HIP_HALF = 0.05; // isotropic half-width (2*0.05 / 0.37 = 0.270)
const EYE_HALF = 0.022;

function isoXToNorm(dxIso: number, aspect: number): number {
  return 0.5 + dxIso / aspect;
}

function solveBendShift(angleDeg: number, d1: number, d2: number): number {
  if (Math.abs(angleDeg) < 1e-6) return 0;
  const t = Math.tan(angleDeg * DEG2RAD);
  if (Math.abs(t) < 1e-9) return 0;
  const s = d1 + d2;
  const disc = s * s + 4 * t * t * d1 * d2;
  return (-s + Math.sqrt(disc)) / (2 * t);
}

/**
 * Create a clean, neutral 33-landmark ViewPoseRecord in isotropic-consistent geometry.
 */
export function makeSyntheticView(
  view: ViewType,
  opts: SyntheticViewOptions = {},
): ViewPoseRecord {
  const width = opts.width ?? 900;
  const height = opts.height ?? 1200;
  const aspect = width / height;

  const autoLandmarks: NormalizedPoint[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.99,
  }));

  const worldLandmarks: WorldPoint[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.99,
  }));

  const setNorm = (idx: number, dxIso: number, y: number, z = 0, vis = 0.99) => {
    autoLandmarks[idx] = { x: isoXToNorm(dxIso, aspect), y, z, visibility: vis };
  };

  const setWorld = (idx: number, x: number, y: number, z: number, vis = 0.99) => {
    worldLandmarks[idx] = { x, y, z, visibility: vis };
  };

  if (view === 'front' || view === 'back') {
    // Front: subject left = viewer right (+x); Back: subject left = viewer left (-x)
    const sideSign = view === 'front' ? 1 : -1;
    const zSign = view === 'front' ? -1 : 1; // nose closer to camera (-z) in front, farther (+z) in back

    setNorm(0, 0, Y_NOSE);
    // Left eye (1, 2, 3), Right eye (4, 5, 6)
    setNorm(1, sideSign * 0.015, Y_EYE);
    setNorm(2, sideSign * EYE_HALF, Y_EYE);
    setNorm(3, sideSign * 0.029, Y_EYE);
    setNorm(4, -sideSign * 0.015, Y_EYE);
    setNorm(5, -sideSign * EYE_HALF, Y_EYE);
    setNorm(6, -sideSign * 0.029, Y_EYE);
    // Ears (7 L, 8 R)
    setNorm(7, sideSign * 0.042, Y_EAR);
    setNorm(8, -sideSign * 0.042, Y_EAR);
    // Mouth (9 L, 10 R)
    setNorm(9, sideSign * 0.014, Y_MOUTH);
    setNorm(10, -sideSign * 0.014, Y_MOUTH);
    // Shoulders (11 L, 12 R), Elbows (13 L, 14 R), Wrists (15 L, 16 R)
    setNorm(11, sideSign * SH_HALF, Y_SH);
    setNorm(12, -sideSign * SH_HALF, Y_SH);
    setNorm(13, sideSign * SH_HALF, Y_ELBOW);
    setNorm(14, -sideSign * SH_HALF, Y_ELBOW);
    setNorm(15, sideSign * SH_HALF, Y_WRIST);
    setNorm(16, -sideSign * SH_HALF, Y_WRIST);
    // Hands (17..22)
    setNorm(17, sideSign * SH_HALF, Y_WRIST + 0.02);
    setNorm(18, -sideSign * SH_HALF, Y_WRIST + 0.02);
    setNorm(19, sideSign * SH_HALF, Y_WRIST + 0.025);
    setNorm(20, -sideSign * SH_HALF, Y_WRIST + 0.025);
    setNorm(21, sideSign * SH_HALF, Y_WRIST + 0.015);
    setNorm(22, -sideSign * SH_HALF, Y_WRIST + 0.015);
    // Hips (23 L, 24 R), Knees (25 L, 26 R), Ankles (27 L, 28 R)
    setNorm(23, sideSign * HIP_HALF, Y_HIP);
    setNorm(24, -sideSign * HIP_HALF, Y_HIP);
    setNorm(25, sideSign * HIP_HALF, Y_KNEE);
    setNorm(26, -sideSign * HIP_HALF, Y_KNEE);
    setNorm(27, sideSign * HIP_HALF, Y_ANKLE);
    setNorm(28, -sideSign * HIP_HALF, Y_ANKLE);
    // Heels (29 L, 30 R), Foot index (31 L, 32 R)
    setNorm(29, sideSign * HIP_HALF, Y_HEEL);
    setNorm(30, -sideSign * HIP_HALF, Y_HEEL);
    setNorm(31, sideSign * (HIP_HALF + 0.005), Y_FOOT);
    setNorm(32, -sideSign * (HIP_HALF + 0.005), Y_FOOT);

    // World landmarks in meters
    setWorld(0, 0, -0.55, zSign * 0.10);
    setWorld(2, sideSign * 0.03, -0.57, zSign * 0.08);
    setWorld(5, -sideSign * 0.03, -0.57, zSign * 0.08);
    setWorld(7, sideSign * 0.08, -0.55, 0);
    setWorld(8, -sideSign * 0.08, -0.55, 0);
    setWorld(11, sideSign * 0.20, -0.35, 0);
    setWorld(12, -sideSign * 0.20, -0.35, 0);
    setWorld(13, sideSign * 0.20, -0.10, 0);
    setWorld(14, -sideSign * 0.20, -0.10, 0);
    setWorld(15, sideSign * 0.20, 0.15, 0);
    setWorld(16, -sideSign * 0.20, 0.15, 0);
    setWorld(23, sideSign * 0.12, 0, 0);
    setWorld(24, -sideSign * 0.12, 0, 0);
    setWorld(25, sideSign * 0.12, 0.42, 0);
    setWorld(26, -sideSign * 0.12, 0.42, 0);
    setWorld(27, sideSign * 0.12, 0.85, 0);
    setWorld(28, -sideSign * 0.12, 0.85, 0);
    setWorld(29, sideSign * 0.12, 0.89, -zSign * 0.04);
    setWorld(30, -sideSign * 0.12, 0.89, -zSign * 0.04);
    setWorld(31, sideSign * 0.12, 0.90, zSign * 0.12);
    setWorld(32, -sideSign * 0.12, 0.90, zSign * 0.12);
  } else {
    // left_side: facingSign = -1 (faces viewer left); right_side: facingSign = +1 (faces viewer right)
    const facingSign = view === 'left_side' ? -1 : 1;
    // Left side has left joints closer to camera (-z); right side has right joints closer (-z)
    const leftZSign = view === 'left_side' ? -1 : 1;

    setNorm(0, facingSign * 0.045, Y_NOSE);
    for (let i = 1; i <= 6; i++) {
      setNorm(i, facingSign * 0.032, Y_EYE);
    }
    setNorm(7, 0, Y_EAR);
    setNorm(8, 0, Y_EAR);
    setNorm(9, facingSign * 0.040, Y_MOUTH);
    setNorm(10, facingSign * 0.040, Y_MOUTH);

    setNorm(11, 0, Y_SH);
    setNorm(12, 0, Y_SH);
    setNorm(13, 0, Y_ELBOW);
    setNorm(14, 0, Y_ELBOW);
    setNorm(15, 0, Y_WRIST);
    setNorm(16, 0, Y_WRIST);
    for (let i = 17; i <= 22; i++) {
      setNorm(i, 0, Y_WRIST + 0.02);
    }
    setNorm(23, 0, Y_HIP);
    setNorm(24, 0, Y_HIP);
    setNorm(25, 0, Y_KNEE);
    setNorm(26, 0, Y_KNEE);
    setNorm(27, 0, Y_ANKLE);
    setNorm(28, 0, Y_ANKLE);
    setNorm(29, -facingSign * 0.015, Y_HEEL);
    setNorm(30, -facingSign * 0.015, Y_HEEL);
    setNorm(31, facingSign * 0.045, Y_FOOT);
    setNorm(32, facingSign * 0.045, Y_FOOT);

    // World landmarks
    setWorld(0, facingSign * 0.10, -0.55, 0);
    setWorld(7, 0, -0.55, leftZSign * 0.08);
    setWorld(8, 0, -0.55, -leftZSign * 0.08);
    setWorld(11, 0, -0.35, leftZSign * 0.20);
    setWorld(12, 0, -0.35, -leftZSign * 0.20);
    setWorld(13, 0, -0.10, leftZSign * 0.20);
    setWorld(14, 0, -0.10, -leftZSign * 0.20);
    setWorld(15, 0, 0.15, leftZSign * 0.20);
    setWorld(16, 0, 0.15, -leftZSign * 0.20);
    setWorld(23, 0, 0, leftZSign * 0.12);
    setWorld(24, 0, 0, -leftZSign * 0.12);
    setWorld(25, 0, 0.42, leftZSign * 0.12);
    setWorld(26, 0, 0.42, -leftZSign * 0.12);
    setWorld(27, 0, 0.85, leftZSign * 0.12);
    setWorld(28, 0, 0.85, -leftZSign * 0.12);
    setWorld(29, -facingSign * 0.04, 0.89, leftZSign * 0.12);
    setWorld(30, -facingSign * 0.04, 0.89, -leftZSign * 0.12);
    setWorld(31, facingSign * 0.12, 0.90, leftZSign * 0.12);
    setWorld(32, facingSign * 0.12, 0.90, -leftZSign * 0.12);
  }

  return {
    view,
    imageWidth: width,
    imageHeight: height,
    flippedHorizontal: false,
    autoLandmarks,
    worldLandmarks,
    manualOverrides: {},
    faceBlurBox: null,
  };
}

/**
 * Simulate a fixed-tripod camera clockwise roll of `rollDeg` by rotating 2D isotropic
 * image coordinates visually counter-clockwise around `(0.5 * aspect, 0.5)` by `rollDeg`,
 * producing `+rollDeg` front-view bias and `-rollDeg` back-view bias in `estimateCameraRoll`.
 */
export function rotateView2D(view: ViewPoseRecord, rollDeg: number): ViewPoseRecord {
  const aspect = view.imageWidth / Math.max(view.imageHeight, 1);
  const cx = 0.5 * aspect;
  const cy = 0.5;
  const rad = rollDeg * DEG2RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rotatePt = (pt: { x: number; y: number }) => {
    const iso = toIsotropic(pt, aspect);
    const rx = iso.x - cx;
    const ry = iso.y - cy;
    // Visual CCW in y-down screen coordinates = CW camera roll:
    // (+x right) rotates upward (-y), (+y down) rotates rightward (+x).
    const rotIso = {
      x: cx + rx * cos + ry * sin,
      y: cy - rx * sin + ry * cos,
    };
    return fromIsotropic(rotIso, aspect);
  };

  const autoLandmarks = view.autoLandmarks.map((pt) => {
    const r = rotatePt(pt);
    return { ...pt, x: r.x, y: r.y };
  });

  const manualOverrides: ViewPoseRecord['manualOverrides'] = {};
  if (view.manualOverrides) {
    for (const [k, ov] of Object.entries(view.manualOverrides)) {
      if (ov) {
        const r = rotatePt(ov);
        manualOverrides[Number(k) as keyof typeof manualOverrides] = { x: r.x, y: r.y };
      }
    }
  }

  return {
    ...view,
    autoLandmarks,
    worldLandmarks: view.worldLandmarks.map((w) => ({ ...w })),
    manualOverrides,
  };
}

/**
 * Create a full 4-view synthetic posture quad with optional independent perturbations
 * matching the exact Spec §6.4 formulas.
 */
export function makeSyntheticQuad(
  opts: SyntheticQuadOptions = {},
): Record<ViewType, ViewPoseRecord> {
  const width = opts.width ?? 900;
  const height = opts.height ?? 1200;
  const aspect = width / height;

  const front = makeSyntheticView('front', { width, height });
  const back = makeSyntheticView('back', { width, height });
  const left_side = makeSyntheticView('left_side', { width, height });
  const right_side = makeSyntheticView('right_side', { width, height });

  const shiftIsoX = (record: ViewPoseRecord, idx: number, dxIso: number) => {
    record.autoLandmarks[idx].x += dxIso / aspect;
  };

  // 1. Shoulder imbalance (+ = left shoulder higher, i.e., smaller y in both front & back)
  if (opts.shoulderImbDeg) {
    const dy = SH_HALF * Math.tan(opts.shoulderImbDeg * DEG2RAD);
    front.autoLandmarks[11].y -= dy;
    front.autoLandmarks[12].y += dy;
    back.autoLandmarks[11].y -= dy;
    back.autoLandmarks[12].y += dy;
  }

  // 2. Hip imbalance (+ = left hip higher)
  if (opts.hipImbDeg) {
    const dy = HIP_HALF * Math.tan(opts.hipImbDeg * DEG2RAD);
    front.autoLandmarks[23].y -= dy;
    front.autoLandmarks[24].y += dy;
    back.autoLandmarks[23].y -= dy;
    back.autoLandmarks[24].y += dy;
  }

  // 3. Thoracic lateral misalignment (+ = upper body leaning right)
  if (opts.thoracicLeanDeg) {
    const dx = TORSO_LEN * Math.tan(opts.thoracicLeanDeg * DEG2RAD);
    // Front: midHip.x - midSh.x = +dx => shift upper body by -dx
    // Back:  midSh.x - midHip.x = +dx => shift upper body by +dx
    for (let i = 0; i <= 16; i++) {
      shiftIsoX(front, i, -dx);
      shiftIsoX(back, i, +dx);
    }
  }

  // 4. Head tilt (+ = left eye higher => head tilted right)
  if (opts.headTiltDeg) {
    const dy = EYE_HALF * Math.tan(opts.headTiltDeg * DEG2RAD);
    for (const i of [1, 2, 3]) front.autoLandmarks[i].y -= dy;
    for (const i of [4, 5, 6]) front.autoLandmarks[i].y += dy;
  }

  // 5. Rounded shoulders (frontal elbow-bow on front view)
  if (opts.roundedShDeg) {
    const rad = opts.roundedShDeg * DEG2RAD;
    const d2 = Y_WRIST - Y_ELBOW;
    // Left arm (viewer right): move wrist inward (-x)
    const p13L = toIsotropic(front.autoLandmarks[13], aspect);
    front.autoLandmarks[15].x = fromIsotropic(
      { x: p13L.x - d2 * Math.sin(rad), y: p13L.y + d2 * Math.cos(rad) },
      aspect,
    ).x;
    front.autoLandmarks[15].y = p13L.y + d2 * Math.cos(rad);
    // Right arm (viewer left): move wrist inward (+x)
    const p14R = toIsotropic(front.autoLandmarks[14], aspect);
    front.autoLandmarks[16].x = fromIsotropic(
      { x: p14R.x + d2 * Math.sin(rad), y: p14R.y + d2 * Math.cos(rad) },
      aspect,
    ).x;
    front.autoLandmarks[16].y = p14R.y + d2 * Math.cos(rad);
  }

  // 6. Knee alignment (+ = Varus / bow legs, - = Valgus / knock knees)
  if (opts.kneeVarusDeg) {
    const dxK = solveBendShift(opts.kneeVarusDeg, Y_KNEE - Y_HIP, Y_ANKLE - Y_KNEE);
    // Front: left knee (25) viewer right (+dxK), right knee (26) viewer left (-dxK)
    shiftIsoX(front, 25, +dxK);
    shiftIsoX(front, 26, -dxK);
    // Back: mirrored so front/back knee check agrees
    shiftIsoX(back, 25, -dxK);
    shiftIsoX(back, 26, +dxK);
  }

  // 7. Swayback posture (+ = pelvis forward, - = posterior pelvic shift)
  if (opts.swaybackDeg) {
    const dxH = solveBendShift(opts.swaybackDeg, TORSO_LEN, LEG_LEN);
    // left_side facingSign = -1 => forward is -x; right_side facingSign = +1 => forward is +x
    shiftIsoX(left_side, 23, -dxH);
    shiftIsoX(left_side, 24, -dxH);
    shiftIsoX(right_side, 23, +dxH);
    shiftIsoX(right_side, 24, +dxH);
  }

  // 8. Upper body rotation (+ = left forward)
  const upper2D = opts.upperRot2DDeg ?? opts.upperRotDeg ?? 0;
  const upper3D = opts.upperRotWorldDeg ?? opts.upperRotDeg ?? 0;
  const lowerDeg = opts.lowerRotDeg ?? 0;

  if (upper2D !== 0) {
    const k = Math.min(1.0, Math.max(0.45, (2 * SH_HALF) / TORSO_LEN));
    const rHalf = 0.5 * k * Math.sin(upper2D * DEG2RAD);
    const deltaIso = rHalf * TORSO_LEN;
    // left_side: rL = -(P(11).x - midHip.x)/H => shift 11 (and ear 7/head) by -deltaIso
    shiftIsoX(left_side, 11, -deltaIso);
    for (let i = 0; i <= 10; i++) shiftIsoX(left_side, i, -deltaIso);
    // right_side: rR = +(P(12).x - midHip.x)/H => shift 12 (and ear 8/head) by -deltaIso
    shiftIsoX(right_side, 12, -deltaIso);
    for (let i = 0; i <= 10; i++) shiftIsoX(right_side, i, -deltaIso);
  }

  // 9. Forward head position (+ = forward, applied after upper rotation so ear-shoulder offset is exact)
  if (opts.forwardHeadDeg) {
    const dxEar = (Y_SH - Y_EAR) * Math.tan(opts.forwardHeadDeg * DEG2RAD);
    // left_side: forward is -x; right_side: forward is +x
    for (let i = 0; i <= 10; i++) {
      shiftIsoX(left_side, i, -dxEar);
      shiftIsoX(right_side, i, +dxEar);
    }
  }

  // 10. Lower body rotation (+ = right foot ahead of left foot)
  if (lowerDeg !== 0) {
    const wHipR = Math.min(0.34, Math.max(0.16, (2 * HIP_HALF) / LEG_LEN));
    const lead = wHipR * Math.tan(lowerDeg * DEG2RAD);
    const dxAnkle = lead * LEG_LEN;
    // Keep near ankle fixed so swayback is unaffected; shift far ankle only
    // left_side: leadL = (P(27).x - P(28).x) / LEG_LEN => shift far ankle 28 by -dxAnkle
    shiftIsoX(left_side, 28, -dxAnkle);
    // right_side: leadR = (P(28).x - P(27).x) / LEG_LEN => shift far ankle 27 by -dxAnkle
    shiftIsoX(right_side, 27, -dxAnkle);

    // World landmarks hip yaw: |w[23].x - w[24].x| = 0.24
    const hipDz = 0.12 * Math.tan(lowerDeg * DEG2RAD);
    front.worldLandmarks[23].z = +hipDz;
    front.worldLandmarks[24].z = -hipDz;
    back.worldLandmarks[23].z = -hipDz;
    back.worldLandmarks[24].z = +hipDz;
  }

  // World landmarks shoulder yaw for upperRot3D (compensated for lowerDeg so tw = shYaw - hipYaw = upper3D)
  if (upper3D !== 0 || lowerDeg !== 0) {
    const shYawDeg = upper3D - lowerDeg;
    const shDz = 0.20 * Math.tan(shYawDeg * DEG2RAD);
    front.worldLandmarks[11].z = -shDz;
    front.worldLandmarks[12].z = +shDz;
    back.worldLandmarks[11].z = +shDz;
    back.worldLandmarks[12].z = -shDz;
  }

  return {
    front,
    left_side,
    right_side,
    back,
  };
}
