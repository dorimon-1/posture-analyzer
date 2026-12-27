import { clamp, EPSILON, round1 } from './geometry';
import type { DeviationId, Severity } from './types';

export interface ThresholdTriplet {
  readonly t0: number;
  readonly t1: number;
  readonly t2: number;
}

/**
 * Exact deviation weights per Spec §6.4–§6.5 (sum = 100.0).
 */
export const DEVIATION_WEIGHTS: Record<DeviationId, number> = {
  upper_body_rotation: 10,
  lower_body_rotation: 10,
  thoracic_misalignment: 11,
  head_tilt: 7,
  rounded_shoulders: 10,
  forward_head: 12,
  shoulder_imbalance: 9,
  hip_imbalance: 10,
  knee_alignment: 9,
  swayback_posture: 12,
};

/**
 * Normal / mild / moderate / severe degree cutoffs (t0, t1, t2) per Spec §6.4.
 */
export const DEVIATION_THRESHOLDS: Record<DeviationId, ThresholdTriplet> = {
  upper_body_rotation: { t0: 4.0, t1: 8.5, t2: 14.0 },
  lower_body_rotation: { t0: 6.0, t1: 12.0, t2: 20.0 },
  thoracic_misalignment: { t0: 1.5, t1: 3.0, t2: 5.0 },
  head_tilt: { t0: 2.0, t1: 4.5, t2: 7.5 },
  rounded_shoulders: { t0: 4.0, t1: 8.0, t2: 13.0 },
  forward_head: { t0: 8.0, t1: 15.0, t2: 23.0 },
  shoulder_imbalance: { t0: 1.5, t1: 3.0, t2: 5.0 },
  hip_imbalance: { t0: 1.5, t1: 3.0, t2: 5.0 },
  knee_alignment: { t0: 3.0, t1: 6.0, t2: 10.0 },
  swayback_posture: { t0: 4.0, t1: 8.0, t2: 13.0 },
};

/**
 * Opposite-direction thresholds for posterior pelvic shift (#10, Spec §6.4).
 */
export const POSTERIOR_PELVIC_SHIFT_THRESHOLDS: ThresholdTriplet = {
  t0: 5.0,
  t1: 9.0,
  t2: 14.0,
};

/**
 * Piecewise-linear C0 continuous severity intensity s(m) in [0, 1] per Spec §6.5.
 * Half-open intervals:
 *   m < t0       -> 0
 *   t0 <= m < t1 -> 0.35 * (m - t0) / (t1 - t0)
 *   t1 <= m < t2 -> 0.35 + 0.35 * (m - t1) / (t2 - t1)
 *   t2 <= m < tCap -> 0.70 + 0.30 * (m - t2) / (tCap - t2), tCap = t2 + (t2 - t1)
 *   m >= tCap    -> 1.0
 */
export function severityIntensity(absDeg: number, t0: number, t1: number, t2: number): number {
  if (!Number.isFinite(absDeg) || absDeg < t0) return 0;
  const tCap = t2 + (t2 - t1);
  if (absDeg < t1) {
    return (0.35 * (absDeg - t0)) / Math.max(t1 - t0, EPSILON);
  }
  if (absDeg < t2) {
    return 0.35 + (0.35 * (absDeg - t1)) / Math.max(t2 - t1, EPSILON);
  }
  if (absDeg < tCap) {
    return 0.7 + (0.3 * (absDeg - t2)) / Math.max(tCap - t2, EPSILON);
  }
  return 1.0;
}

/**
 * Classify absolute metric magnitude into severity band using half-open intervals.
 */
export function classifySeverity(absDeg: number, t0: number, t1: number, t2: number): Severity {
  if (!Number.isFinite(absDeg) || absDeg < t0) return 'normal';
  if (absDeg < t1) return 'mild';
  if (absDeg < t2) return 'moderate';
  return 'severe';
}

/**
 * Compute overall posture score in [0.0, 100.0] rounded to 1 decimal place.
 * Supports partial-view normalization when a subset of weights is provided.
 */
export function computeOverallScore(
  items: Array<{ weight: number; deduction: number }>,
): number {
  let sumWeights = 0;
  let sumDeductions = 0;
  for (const item of items) {
    if (Number.isFinite(item.weight) && item.weight > 0) {
      sumWeights += item.weight;
      sumDeductions += Number.isFinite(item.deduction) ? Math.max(0, item.deduction) : 0;
    }
  }
  if (sumWeights <= 0) return 100.0;
  const raw = clamp(100 * (1 - sumDeductions / sumWeights), 0, 100);
  return round1(raw);
}

/**
 * Score color band thresholds per Spec §6.5:
 *   >= 85.0 -> green
 *   65.0..84.9 -> amber
 *   < 65.0 -> red
 */
export function getScoreBand(score: number): 'green' | 'amber' | 'red' {
  if (score >= 85) return 'green';
  if (score >= 65) return 'amber';
  return 'red';
}
