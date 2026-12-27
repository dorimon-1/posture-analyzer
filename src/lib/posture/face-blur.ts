import { clamp, EPSILON } from './geometry';
import type { BlurBox, FrontBlurStyle, NormalizedPoint, ViewType } from './types';

function clampBox(x: number, y: number, w: number, h: number): BlurBox {
  const x1 = clamp(x, 0, 1);
  const y1 = clamp(y, 0, 1);
  const x2 = clamp(x + w, 0, 1);
  const y2 = clamp(y + h, 0, 1);
  return {
    x: x1,
    y: y1,
    w: Math.max(0, x2 - x1),
    h: Math.max(0, y2 - y1),
  };
}

/**
 * Derive normalized [0, 1] face-blur bounding box per Spec §6.2.
 * Returns null for the back view (face is not visible).
 */
export function deriveFaceBlurBox(
  view: ViewType,
  lm: NormalizedPoint[],
  aspect: number,
  frontStyle: FrontBlurStyle = 'full_face',
): BlurBox | null {
  if (view === 'back' || lm.length < 11) {
    return null;
  }

  const safeAspect = Number.isFinite(aspect) && aspect > EPSILON ? aspect : 1;

  if (view === 'front') {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    for (let i = 0; i <= 10; i++) {
      const x = lm[i].x;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }

    const faceW = Math.max(maxX - minX, 0.04);
    const eyeY = (lm[2].y + lm[5].y) / 2;
    const mouthY = (lm[9].y + lm[10].y) / 2;
    const spanY = Math.max(mouthY - eyeY, 0.025);

    if (frontStyle === 'eye_strip') {
      return clampBox(minX - 0.15 * faceW, eyeY - 0.45 * spanY, 1.3 * faceW, 0.9 * spanY);
    }

    return clampBox(minX - 0.25 * faceW, eyeY - 1.15 * spanY, 1.5 * faceW, 2.85 * spanY);
  }

  // left_side or right_side
  const nearEar = view === 'left_side' ? 7 : 8;
  const dx = Math.max(Math.abs(lm[0].x - lm[nearEar].x), 0.035);
  const dy = dx * safeAspect;

  return clampBox(
    Math.min(lm[0].x, lm[nearEar].x) - 0.45 * dx,
    lm[nearEar].y - 1.15 * dy,
    2.1 * dx,
    2.3 * dy,
  );
}
