import type { LandmarkIndex, NormalizedPoint, ViewPoseRecord, ViewType, WorldPoint } from './types';
import { validateViewPose } from './validate-pose';

export type LiveScanStatus =
  | 'no_person'
  | 'multiple_people'
  | 'step_back'
  | 'step_closer'
  | 'center_body'
  | 'wrong_facing'
  | 'hold_still'
  | 'ready';

export interface LiveScanChecks {
  inFrame: boolean;
  distanceOk: boolean;
  centered: boolean;
  facingOk: boolean;
  still: boolean;
}

export interface LiveScanFeedback {
  status: LiveScanStatus;
  headline: string;
  spokenCue: string;
  isReadyToCount: boolean;
  checks: LiveScanChecks;
}

export interface LiveScanInput {
  expectedView: ViewType;
  poseCount: number;
  landmarks: NormalizedPoint[];
  worldLandmarks: WorldPoint[];
  imageWidth: number;
  imageHeight: number;
  prevLandmarks: NormalizedPoint[] | null;
}

export interface PhoneLevelStatus {
  hasSensor: boolean;
  pitchDeg: number | null;
  rollDeg: number | null;
  pitchOk: boolean;
  rollOk: boolean;
  isLevel: boolean;
  guidance: string;
}

const STABILITY_INDICES: readonly LandmarkIndex[] = [0, 11, 12, 23, 24, 27, 28];
const MAX_STABILITY_DELTA = 0.018;
const MIN_CENTER_X = 0.28;
const MAX_CENTER_X = 0.72;
const MIN_BODY_SPAN = 0.4;
const MAX_BODY_SPAN = 0.92;

const FACING_COACHING: Record<ViewType, { headline: string; spoken: string }> = {
  front: {
    headline: 'Face the camera squarely',
    spoken: 'Face the camera squarely with your arms relaxed.',
  },
  left_side: {
    headline: 'Turn 90° — left side to camera',
    spoken: 'Turn 90 degrees so your left side faces the camera.',
  },
  back: {
    headline: 'Turn around — back to camera',
    spoken: 'Turn around so your back faces the camera.',
  },
  right_side: {
    headline: 'Turn 90° — right side to camera',
    spoken: 'Turn 90 degrees so your right side faces the camera.',
  },
};

export function evaluatePhoneLevel(
  beta: number | null | undefined,
  gamma: number | null | undefined,
): PhoneLevelStatus {
  if (
    beta === null ||
    beta === undefined ||
    gamma === null ||
    gamma === undefined ||
    !Number.isFinite(beta) ||
    !Number.isFinite(gamma)
  ) {
    return {
      hasSensor: false,
      pitchDeg: null,
      rollDeg: null,
      pitchOk: true,
      rollOk: true,
      isLevel: true,
      guidance: 'Prop phone upright at waist height',
    };
  }

  const pitchDeg = Math.round(beta);
  const rollDeg = Math.round(gamma);
  const pitchOk = beta >= 82 && beta <= 98;
  const rollOk = Math.abs(gamma) <= 6;
  const isLevel = pitchOk && rollOk;

  let guidance = 'Phone is upright & level — ready!';
  if (!pitchOk) {
    guidance =
      beta < 82
        ? 'Tilt the top of your phone slightly forward (more upright)'
        : 'Tilt the top of your phone slightly back (more upright)';
  } else if (!rollOk) {
    guidance = 'Straighten sideways tilt until the level turns green';
  }

  return {
    hasSensor: true,
    pitchDeg,
    rollDeg,
    pitchOk,
    rollOk,
    isLevel,
    guidance,
  };
}

function averageLandmarkMotion(
  curr: NormalizedPoint[],
  prev: NormalizedPoint[] | null,
): number {
  if (!prev || prev.length < 33 || curr.length < 33) {
    return 0;
  }
  let sum = 0;
  for (const idx of STABILITY_INDICES) {
    const dx = curr[idx].x - prev[idx].x;
    const dy = curr[idx].y - prev[idx].y;
    sum += Math.hypot(dx, dy);
  }
  return sum / STABILITY_INDICES.length;
}

export function evaluateLiveScanFrame(input: LiveScanInput): LiveScanFeedback {
  const { expectedView, poseCount, landmarks, worldLandmarks, imageWidth, imageHeight, prevLandmarks } =
    input;

  if (poseCount === 0 || landmarks.length < 33 || worldLandmarks.length < 33) {
    return {
      status: 'no_person',
      headline: 'Step into the frame',
      spokenCue: 'Step back into view so your full body is visible.',
      isReadyToCount: false,
      checks: {
        inFrame: false,
        distanceOk: false,
        centered: false,
        facingOk: false,
        still: false,
      },
    };
  }

  if (poseCount > 1) {
    return {
      status: 'multiple_people',
      headline: 'Only one person in frame',
      spokenCue: 'Make sure only you are in the camera frame.',
      isReadyToCount: false,
      checks: {
        inFrame: false,
        distanceOk: false,
        centered: false,
        facingOk: false,
        still: false,
      },
    };
  }

  const record: ViewPoseRecord = {
    view: expectedView,
    imageWidth: Math.max(imageWidth, 480),
    imageHeight: Math.max(imageHeight, 640),
    flippedHorizontal: false,
    autoLandmarks: landmarks,
    worldLandmarks,
    manualOverrides: {},
    faceBlurBox: null,
  };

  const validation = validateViewPose(record, poseCount);
  const errorCodes = new Set(validation.blockingErrors.map((e) => e.code));

  const midEarY = (landmarks[7].y + landmarks[8].y) / 2;
  const midAnkleY = (landmarks[27].y + landmarks[28].y) / 2;
  const bodySpan = midAnkleY - midEarY;

  const croppedOrOut =
    errorCodes.has('out_of_frame') ||
    errorCodes.has('head_cropped') ||
    errorCodes.has('feet_cropped') ||
    errorCodes.has('low_visibility');

  const tooClose = bodySpan > MAX_BODY_SPAN;
  const tooFar = bodySpan < MIN_BODY_SPAN;
  const inFrame = !croppedOrOut;
  const distanceOk = !tooClose && !tooFar;

  const midHipX = (landmarks[23].x + landmarks[24].x) / 2;
  const centered = midHipX >= MIN_CENTER_X && midHipX <= MAX_CENTER_X;

  const facingOk =
    !errorCodes.has('wrong_facing') &&
    !errorCodes.has('wrong_facing_swap') &&
    !errorCodes.has('face_not_visible');

  const motion = averageLandmarkMotion(landmarks, prevLandmarks);
  const still = motion <= MAX_STABILITY_DELTA;

  // Priority 1: Horizontal centering (check before step_back when user stepped off-side)
  if (!centered && !tooClose && !tooFar) {
    let headline = 'Center yourself in the frame';
    let spokenCue = 'Move into the center of the frame.';
    if (expectedView === 'front') {
      // Unmirrored sensor: x < 0.28 means subject is toward their anatomical right -> move left
      const dir = midHipX < MIN_CENTER_X ? 'left' : 'right';
      headline = `Move slightly to your ${dir}`;
      spokenCue = `Step slightly to your ${dir}.`;
    } else if (expectedView === 'back') {
      // Facing away: x < 0.28 means subject is toward their anatomical left -> move right
      const dir = midHipX < MIN_CENTER_X ? 'right' : 'left';
      headline = `Move slightly to your ${dir}`;
      spokenCue = `Step slightly to your ${dir}.`;
    }
    return {
      status: 'center_body',
      headline,
      spokenCue,
      isReadyToCount: false,
      checks: { inFrame, distanceOk, centered: false, facingOk, still },
    };
  }

  // Priority 2: Full body cropped or too close -> step back
  if (croppedOrOut || tooClose) {
    return {
      status: 'step_back',
      headline: 'Step back — head to feet in frame',
      spokenCue: 'Step back a little so your whole body fits in frame.',
      isReadyToCount: false,
      checks: { inFrame: false, distanceOk: !tooClose, centered, facingOk, still },
    };
  }

  // Priority 3: Too far -> step closer
  if (tooFar) {
    return {
      status: 'step_closer',
      headline: 'Step closer to the camera',
      spokenCue: 'Take one step closer to the camera.',
      isReadyToCount: false,
      checks: { inFrame, distanceOk: false, centered, facingOk, still },
    };
  }

  // Priority 4: Center check (fallback if distance check passed)
  if (!centered) {
    return {
      status: 'center_body',
      headline: 'Center yourself in the frame',
      spokenCue: 'Move into the center of the frame.',
      isReadyToCount: false,
      checks: { inFrame, distanceOk, centered: false, facingOk, still },
    };
  }

  // Priority 5: Facing orientation for current angle
  if (!facingOk) {
    const coach = FACING_COACHING[expectedView];
    return {
      status: 'wrong_facing',
      headline: coach.headline,
      spokenCue: coach.spoken,
      isReadyToCount: false,
      checks: { inFrame, distanceOk, centered, facingOk: false, still },
    };
  }

  // Priority 6: Stillness
  if (!still) {
    return {
      status: 'hold_still',
      headline: 'Hold still...',
      spokenCue: 'Hold still.',
      isReadyToCount: false,
      checks: { inFrame, distanceOk, centered, facingOk, still: false },
    };
  }

  return {
    status: 'ready',
    headline: 'Perfect! Hold still',
    spokenCue: 'Hold still.',
    isReadyToCount: true,
    checks: { inFrame: true, distanceOk: true, centered: true, facingOk: true, still: true },
  };
}
