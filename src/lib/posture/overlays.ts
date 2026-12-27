import { clamp } from './geometry';
import type { DeviationId, LandmarkIndex, NormalizedPoint, OverlayPrimitive, ViewType } from './types';

export const OVERLAY_STYLE = {
  dashDark: '#1F2937',
  dashLight: '#FFFFFF',
  segmentColor: '#EF4444',
  dotFill: '#FACC15',
  dotStroke: '#CA8A04',
} as const;

function getPoint(lm: NormalizedPoint[], idx: LandmarkIndex): { x: number; y: number } {
  const pt = lm[idx];
  return {
    x: pt && Number.isFinite(pt.x) ? pt.x : 0.5,
    y: pt && Number.isFinite(pt.y) ? pt.y : 0.5,
  };
}

function midNorm(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

function dot(lm: NormalizedPoint[], idx: LandmarkIndex): OverlayPrimitive {
  const p = getPoint(lm, idx);
  return { kind: 'dot', x: p.x, y: p.y, landmarkIndex: idx };
}

function virtualDot(p: { x: number; y: number }): OverlayPrimitive {
  return { kind: 'dot', x: p.x, y: p.y };
}

function seg(from: { x: number; y: number }, to: { x: number; y: number }): OverlayPrimitive {
  return { kind: 'segment', from, to };
}

/**
 * Build PDF- and SVG-matching OverlayPrimitive[] in normalized [0, 1] photo coordinates
 * per Spec §6.4 column 7.
 */
export function buildDeviationOverlays(
  id: DeviationId,
  _direction: string,
  primaryView: ViewType,
  lm: NormalizedPoint[],
): OverlayPrimitive[] {
  switch (id) {
    case 'upper_body_rotation': {
      const isLeft = primaryView === 'left_side';
      const shIdx: LandmarkIndex = isLeft ? 11 : 12;
      const hipIdx: LandmarkIndex = isLeft ? 23 : 24;
      const ankIdx: LandmarkIndex = isLeft ? 27 : 28;
      const pSh = getPoint(lm, shIdx);
      const pHip = getPoint(lm, hipIdx);
      const pAnk = getPoint(lm, ankIdx);
      return [
        { kind: 'dashed_vline', x: pAnk.x },
        seg(pSh, pHip),
        seg(pHip, pAnk),
        dot(lm, shIdx),
        dot(lm, hipIdx),
        dot(lm, ankIdx),
      ];
    }

    case 'lower_body_rotation': {
      const p27 = getPoint(lm, 27);
      const p28 = getPoint(lm, 28);
      return [
        { kind: 'dashed_vline', x: p27.x },
        { kind: 'dashed_vline', x: p28.x },
        seg(p27, p28),
        dot(lm, 27),
        dot(lm, 28),
      ];
    }

    case 'thoracic_misalignment': {
      const p11 = getPoint(lm, 11);
      const p12 = getPoint(lm, 12);
      const p23 = getPoint(lm, 23);
      const p24 = getPoint(lm, 24);
      const midSh = midNorm(p11, p12);
      const midHip = midNorm(p23, p24);
      return [
        { kind: 'dashed_vline', x: midHip.x },
        seg(p12, p11),
        seg(p24, p23),
        seg(midSh, midHip),
        dot(lm, 12),
        virtualDot(midSh),
        dot(lm, 11),
        dot(lm, 24),
        virtualDot(midHip),
        dot(lm, 23),
      ];
    }

    case 'head_tilt': {
      const useEyes = (lm[2]?.visibility ?? 1) >= 0.5 && (lm[5]?.visibility ?? 1) >= 0.5;
      const leftIdx: LandmarkIndex = useEyes ? 2 : 7;
      const rightIdx: LandmarkIndex = useEyes ? 5 : 8;
      const pL = getPoint(lm, leftIdx);
      const pR = getPoint(lm, rightIdx);
      const midEye = midNorm(pL, pR);
      return [
        {
          kind: 'dashed_hline',
          y: midEye.y,
          x1: clamp(midEye.x - 0.12, 0, 1),
          x2: clamp(midEye.x + 0.12, 0, 1),
        },
        seg(pL, pR),
        dot(lm, leftIdx),
        dot(lm, rightIdx),
      ];
    }

    case 'rounded_shoulders': {
      const p11 = getPoint(lm, 11);
      const p12 = getPoint(lm, 12);
      const p13 = getPoint(lm, 13);
      const p14 = getPoint(lm, 14);
      const p15 = getPoint(lm, 15);
      const p16 = getPoint(lm, 16);
      return [
        seg(p12, p14),
        seg(p14, p16),
        seg(p11, p13),
        seg(p13, p15),
        dot(lm, 12),
        dot(lm, 14),
        dot(lm, 16),
        dot(lm, 11),
        dot(lm, 13),
        dot(lm, 15),
      ];
    }

    case 'forward_head': {
      const isLeft = primaryView === 'left_side';
      const earIdx: LandmarkIndex = isLeft ? 7 : 8;
      const shIdx: LandmarkIndex = isLeft ? 11 : 12;
      const pEar = getPoint(lm, earIdx);
      const pSh = getPoint(lm, shIdx);
      return [
        { kind: 'dashed_vline', x: pSh.x },
        seg(pEar, pSh),
        dot(lm, earIdx),
        dot(lm, shIdx),
      ];
    }

    case 'shoulder_imbalance': {
      const p11 = getPoint(lm, 11);
      const p12 = getPoint(lm, 12);
      const midSh = midNorm(p11, p12);
      return [
        { kind: 'dashed_vline', x: midSh.x },
        { kind: 'dashed_hline', y: midSh.y },
        seg(p11, p12),
        dot(lm, 11),
        dot(lm, 12),
      ];
    }

    case 'hip_imbalance': {
      const p23 = getPoint(lm, 23);
      const p24 = getPoint(lm, 24);
      const midHip = midNorm(p23, p24);
      return [
        { kind: 'dashed_vline', x: midHip.x },
        { kind: 'dashed_hline', y: midHip.y },
        seg(p23, p24),
        dot(lm, 23),
        dot(lm, 24),
      ];
    }

    case 'knee_alignment': {
      const p23 = getPoint(lm, 23);
      const p24 = getPoint(lm, 24);
      const p25 = getPoint(lm, 25);
      const p26 = getPoint(lm, 26);
      const p27 = getPoint(lm, 27);
      const p28 = getPoint(lm, 28);
      return [
        seg(p24, p26),
        seg(p26, p28),
        seg(p23, p25),
        seg(p25, p27),
        dot(lm, 24),
        dot(lm, 26),
        dot(lm, 28),
        dot(lm, 23),
        dot(lm, 25),
        dot(lm, 27),
      ];
    }

    case 'swayback_posture': {
      const isLeft = primaryView === 'left_side';
      const shIdx: LandmarkIndex = isLeft ? 11 : 12;
      const hipIdx: LandmarkIndex = isLeft ? 23 : 24;
      const ankIdx: LandmarkIndex = isLeft ? 27 : 28;
      const pSh = getPoint(lm, shIdx);
      const pHip = getPoint(lm, hipIdx);
      const pAnk = getPoint(lm, ankIdx);
      return [
        { kind: 'dashed_vline', x: pAnk.x },
        seg(pSh, pHip),
        seg(pHip, pAnk),
        dot(lm, shIdx),
        dot(lm, hipIdx),
        dot(lm, ankIdx),
      ];
    }
  }
}
