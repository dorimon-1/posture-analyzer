import { round1 } from './geometry';
import { CANONICAL_DEVIATION_IDS } from './types';
import type { DeviationId, DeviationResult, Severity, ViewType } from './types';

export type DeviationComparisonStatus = 'improved' | 'unchanged' | 'worsened';

export interface DeviationDelta {
  id: DeviationId;
  title: string;
  primaryView: ViewType;
  baselineDeg: number;
  followUpDeg: number;
  baselineAbsDeg: number;
  followUpAbsDeg: number;
  absDeltaDeg: number;
  baselineSeverity: Severity;
  followUpSeverity: Severity;
  status: DeviationComparisonStatus;
}

export interface AssessmentComparison {
  scoreDelta: number;
  deviationsCountDelta: number;
  deviations: DeviationDelta[];
}

const DEADBAND_DEG = 0.5;

/**
 * Deterministically compare a baseline assessment against a follow-up assessment
 * using a ±0.5° deadband on absolute metric magnitude per Spec §6.5.
 */
export function compareAssessments(
  baseline: { overallScore: number; deviationsCount: number; deviations: DeviationResult[] },
  followUp: { overallScore: number; deviationsCount: number; deviations: DeviationResult[] },
): AssessmentComparison {
  const baseById = new Map<DeviationId, DeviationResult>(
    baseline.deviations.map((d) => [d.id, d]),
  );
  const followById = new Map<DeviationId, DeviationResult>(
    followUp.deviations.map((d) => [d.id, d]),
  );

  const deviations: DeviationDelta[] = [];

  for (const id of CANONICAL_DEVIATION_IDS) {
    const b = baseById.get(id);
    const f = followById.get(id);
    if (!b || !f) continue;

    const absDeltaDeg = round1(f.absMetricDeg - b.absMetricDeg);
    let status: DeviationComparisonStatus;
    if (absDeltaDeg <= -DEADBAND_DEG) {
      status = 'improved';
    } else if (absDeltaDeg >= DEADBAND_DEG) {
      status = 'worsened';
    } else {
      status = 'unchanged';
    }

    deviations.push({
      id,
      title: f.detected ? f.title : b.detected ? b.title : f.title,
      primaryView: f.primaryView,
      baselineDeg: round1(b.metricDeg),
      followUpDeg: round1(f.metricDeg),
      baselineAbsDeg: round1(b.absMetricDeg),
      followUpAbsDeg: round1(f.absMetricDeg),
      absDeltaDeg,
      baselineSeverity: b.severity,
      followUpSeverity: f.severity,
      status,
    });
  }

  return {
    scoreDelta: round1(followUp.overallScore - baseline.overallScore),
    deviationsCountDelta: followUp.deviationsCount - baseline.deviationsCount,
    deviations,
  };
}
