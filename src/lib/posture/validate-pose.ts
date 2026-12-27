import { EPSILON, midPoint, resolveEffectiveLandmarks, toIsotropic } from './geometry';
import type {
  LandmarkIndex,
  ViewPoseRecord,
  ViewType,
  ViewValidationIssue,
  ViewValidationResult,
} from './types';

export const REQUIRED_LANDMARKS_BY_VIEW: Record<ViewType, readonly LandmarkIndex[]> = {
  front: [0, 2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28],
  back: [7, 8, 11, 12, 23, 24, 25, 26, 27, 28],
  left_side: [0, 7, 11, 13, 15, 23, 25, 27],
  right_side: [0, 8, 12, 14, 16, 24, 26, 28],
} as const;

const HEAD_LANDMARKS_BY_VIEW: Record<ViewType, readonly LandmarkIndex[]> = {
  front: [0, 2, 5, 7, 8],
  back: [7, 8],
  left_side: [0, 7],
  right_side: [0, 8],
} as const;

const ANKLE_LANDMARKS_BY_VIEW: Record<ViewType, readonly LandmarkIndex[]> = {
  front: [27, 28],
  back: [27, 28],
  left_side: [27],
  right_side: [28],
} as const;

const MIN_FRAME_BOUND = 0.02;
const MAX_FRAME_BOUND = 0.98;

export function validateViewPose(
  record: ViewPoseRecord,
  detectedPoseCount = 1,
): ViewValidationResult {
  const blockingErrors: ViewValidationIssue[] = [];
  const warnings: ViewValidationIssue[] = [];
  let suggestedSwapView: ViewType | null = null;

  // 1. Pose count check
  if (detectedPoseCount === 0) {
    blockingErrors.push({
      code: 'no_pose_detected',
      message: 'No person was detected in this photo. Make sure your full body is clearly visible.',
    });
    return { valid: false, blockingErrors, warnings, suggestedSwapView };
  }

  if (detectedPoseCount > 1) {
    blockingErrors.push({
      code: 'multiple_poses',
      message: 'Multiple people were detected. Please capture a photo with only one person in frame.',
    });
    return { valid: false, blockingErrors, warnings, suggestedSwapView };
  }

  // 2. Resolution check (240x320 blocking, 480x640 soft warn)
  const minDim = Math.min(record.imageWidth, record.imageHeight);
  const maxDim = Math.max(record.imageWidth, record.imageHeight);
  if (!Number.isFinite(minDim) || !Number.isFinite(maxDim) || minDim < 240 || maxDim < 320) {
    blockingErrors.push({
      code: 'low_resolution',
      message: `Image resolution (${record.imageWidth}×${record.imageHeight}) is below the minimum 240×320 required for reliable landmarking.`,
    });
  } else if (minDim < 480 || maxDim < 640) {
    warnings.push({
      code: 'recommended_resolution',
      message: `Image resolution (${record.imageWidth}×${record.imageHeight}) is below the recommended 480×640.`,
    });
  }

  const lm = resolveEffectiveLandmarks(record);
  const w = record.worldLandmarks;

  if (lm.length < 33 || w.length < 33) {
    blockingErrors.push({
      code: 'incomplete_landmarks',
      message: 'Pose detection returned fewer than 33 landmarks.',
    });
    return { valid: false, blockingErrors, warnings, suggestedSwapView };
  }

  // 3. Required landmarks bounds [0.02, 0.98] & visibility checks
  // Bounds are checked strictly regardless of visibility because MediaPipe extrapolates off-frame joints.
  const required = REQUIRED_LANDMARKS_BY_VIEW[record.view];
  const outOfFrameIndices: number[] = [];
  const lowVisIndices: number[] = [];
  const moderateVisIndices: number[] = [];

  for (const idx of required) {
    const pt = lm[idx];
    const inBounds =
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y) &&
      pt.x >= MIN_FRAME_BOUND &&
      pt.x <= MAX_FRAME_BOUND &&
      pt.y >= MIN_FRAME_BOUND &&
      pt.y <= MAX_FRAME_BOUND;

    if (!inBounds) {
      outOfFrameIndices.push(idx);
    }

    const vis = pt.visibility ?? 1;
    if (vis < 0.5) {
      lowVisIndices.push(idx);
    } else if (vis < 0.7) {
      moderateVisIndices.push(idx);
    }
  }

  if (outOfFrameIndices.length > 0) {
    blockingErrors.push({
      code: 'out_of_frame',
      message: `Required body landmarks (${outOfFrameIndices.join(', ')}) are too close to or outside the photo border. Step back so your full body fits inside the frame.`,
    });
  }

  if (lowVisIndices.length > 0) {
    blockingErrors.push({
      code: 'low_visibility',
      message: `Required body landmarks (${lowVisIndices.join(', ')}) have low visibility (< 0.50). Improve lighting or remove obstructions.`,
    });
  }

  if (moderateVisIndices.length > 0) {
    warnings.push({
      code: 'moderate_visibility',
      message: `Some landmarks (${moderateVisIndices.join(', ')}) have moderate visibility (0.50–0.70); consider verifying dot placement.`,
    });
  }

  // Soft-check far ankle on side views
  if (record.view === 'left_side' || record.view === 'right_side') {
    const farAnkleIdx: LandmarkIndex = record.view === 'left_side' ? 28 : 27;
    const farAnkleVis = lm[farAnkleIdx].visibility ?? 1;
    if (farAnkleVis < 0.5) {
      warnings.push({
        code: 'far_ankle_occluded',
        message: 'Far ankle is partially occluded; lower-body rotation accuracy may be reduced.',
      });
    }
  }

  // 4. Headroom, footroom & body span checks
  const minHeadY = Math.min(...HEAD_LANDMARKS_BY_VIEW[record.view].map((i) => lm[i].y));
  if (minHeadY < 0.03) {
    blockingErrors.push({
      code: 'head_cropped',
      message: 'Top of the head is too close to the top border of the frame.',
    });
  }

  const maxAnkleY = Math.max(...ANKLE_LANDMARKS_BY_VIEW[record.view].map((i) => lm[i].y));
  if (maxAnkleY > 0.98) {
    blockingErrors.push({
      code: 'feet_cropped',
      message: 'Ankles/feet are cropped or too close to the bottom border of the frame.',
    });
  }

  const midEarY = (lm[7].y + lm[8].y) / 2;
  const midAnkleY = (lm[27].y + lm[28].y) / 2;
  const bodySpan = midAnkleY - midEarY;
  if (bodySpan < 0.4) {
    warnings.push({
      code: 'subject_too_far',
      message: 'Subject occupies less than 40% of frame height; moving closer improves accuracy.',
    });
  } else if (bodySpan > 0.92) {
    warnings.push({
      code: 'subject_too_close',
      message: 'Subject fills over 92% of frame height; stepping back slightly avoids edge distortion.',
    });
  }

  // 5. Facing-direction verification & swap detection
  const aspect = record.imageWidth / Math.max(record.imageHeight, 1);
  const p11 = toIsotropic(lm[11], aspect);
  const p12 = toIsotropic(lm[12], aspect);
  const p23 = toIsotropic(lm[23], aspect);
  const p24 = toIsotropic(lm[24], aspect);
  const midSh = midPoint(p11, p12);
  const midHip = midPoint(p23, p24);
  const torsoLen = Math.max(Math.abs(midHip.y - midSh.y), EPSILON);
  const shSpan = Math.abs(p11.x - p12.x) / torsoLen;
  const midEarWz = (w[7].z + w[8].z) / 2;

  if (record.view === 'front') {
    const looksBack = lm[11].x < lm[12].x && w[0].z > midEarWz;
    if (looksBack && shSpan >= 0.35) {
      suggestedSwapView = 'back';
      blockingErrors.push({
        code: 'wrong_facing_swap',
        message: 'This photo appears to be a back view placed in the front slot.',
      });
    } else if (shSpan < 0.35) {
      blockingErrors.push({
        code: 'wrong_facing',
        message: 'Subject appears turned sideways rather than facing the camera squarely.',
      });
    } else {
      if (lm[11].x <= lm[12].x || w[0].z >= midEarWz) {
        if (lm[11].x < lm[12].x) suggestedSwapView = 'back';
        blockingErrors.push({
          code: 'wrong_facing',
          message: 'Subject does not appear to be facing the camera directly.',
        });
      }
      const avgFaceVis =
        ((lm[0].visibility ?? 1) + (lm[2].visibility ?? 1) + (lm[5].visibility ?? 1)) / 3;
      if (avgFaceVis < 0.65) {
        blockingErrors.push({
          code: 'face_not_visible',
          message: 'Face landmarks are not clearly visible for the front view.',
        });
      }
    }
  } else if (record.view === 'back') {
    const looksFront = lm[11].x > lm[12].x && w[0].z < midEarWz;
    if (looksFront && shSpan >= 0.35) {
      suggestedSwapView = 'front';
      blockingErrors.push({
        code: 'wrong_facing_swap',
        message: 'This photo appears to be a front view placed in the back slot.',
      });
    } else if (shSpan < 0.35) {
      blockingErrors.push({
        code: 'wrong_facing',
        message: 'Subject appears turned sideways rather than facing directly away from the camera.',
      });
    } else if (lm[11].x >= lm[12].x || w[0].z <= midEarWz) {
      if (lm[11].x > lm[12].x) suggestedSwapView = 'front';
      blockingErrors.push({
        code: 'wrong_facing',
        message: 'Subject does not appear to be facing away from the camera.',
      });
    }
  } else if (record.view === 'left_side') {
    const noseLeft = lm[0].x < lm[7].x;
    const leftShCloser = w[11].z < w[12].z;
    const footLeft = lm[31].x < lm[29].x;

    const noseRight = lm[0].x > lm[8].x;
    const rightShCloser = w[12].z < w[11].z;
    const footRight = lm[32].x > lm[30].x;
    const rightVotes = Number(noseRight) + Number(rightShCloser) + Number(footRight);
    const leftVotes = Number(noseLeft) + Number(leftShCloser) + Number(footLeft);

    if (shSpan > 0.42) {
      blockingErrors.push({
        code: 'wrong_facing',
        message: 'Shoulders appear too wide for a side profile. Turn a full 90° to your left.',
      });
    } else {
      if (shSpan > 0.35) {
        warnings.push({
          code: 'partial_side_turn',
          message: 'Turn a full 90° so your side profile is perpendicular to the camera.',
        });
      }
      if (rightVotes >= 2 && (!noseLeft || !leftShCloser)) {
        suggestedSwapView = 'right_side';
        blockingErrors.push({
          code: 'wrong_facing_swap',
          message: 'This photo appears to be a right-side view placed in the left-side slot.',
        });
      } else if (leftVotes < 2 || (!noseLeft && !leftShCloser)) {
        blockingErrors.push({
          code: 'wrong_facing',
          message: 'Subject does not appear to be facing left in the left-side slot.',
        });
      }
    }
  } else if (record.view === 'right_side') {
    const noseRight = lm[0].x > lm[8].x;
    const rightShCloser = w[12].z < w[11].z;
    const footRight = lm[32].x > lm[30].x;

    const noseLeft = lm[0].x < lm[7].x;
    const leftShCloser = w[11].z < w[12].z;
    const footLeft = lm[31].x < lm[29].x;
    const leftVotes = Number(noseLeft) + Number(leftShCloser) + Number(footLeft);
    const rightVotes = Number(noseRight) + Number(rightShCloser) + Number(footRight);

    if (shSpan > 0.42) {
      blockingErrors.push({
        code: 'wrong_facing',
        message: 'Shoulders appear too wide for a side profile. Turn a full 90° to your right.',
      });
    } else {
      if (shSpan > 0.35) {
        warnings.push({
          code: 'partial_side_turn',
          message: 'Turn a full 90° so your side profile is perpendicular to the camera.',
        });
      }
      if (leftVotes >= 2 && (!noseRight || !rightShCloser)) {
        suggestedSwapView = 'left_side';
        blockingErrors.push({
          code: 'wrong_facing_swap',
          message: 'This photo appears to be a left-side view placed in the right-side slot.',
        });
      } else if (rightVotes < 2 || (!noseRight && !rightShCloser)) {
        blockingErrors.push({
          code: 'wrong_facing',
          message: 'Subject does not appear to be facing right in the right-side slot.',
        });
      }
    }
  }

  return {
    valid: blockingErrors.length === 0,
    blockingErrors,
    warnings,
    suggestedSwapView,
  };
}
