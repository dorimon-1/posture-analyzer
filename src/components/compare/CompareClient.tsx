'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  Award,
  GitCompareArrows,
  Loader2,
  Minus,
  Plus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { AnnotatedPhoto } from '@/components/posture/AnnotatedPhoto';
import {
  formatSignedDeg,
  SEVERITY_BADGE_CLASSES,
  SEVERITY_LABELS,
  VIEW_DISPLAY_LABELS,
} from '@/components/report/DeviationCard';
import type {
  AssessmentDetail,
  AssessmentSummary,
  CompareAssessmentsResult,
} from '@/lib/api/assessment-schemas';
import type {
  AssessmentComparison,
  DeviationComparisonStatus,
  DeviationDelta,
} from '@/lib/posture/compare';
import { NON_DIAGNOSTIC_DISCLAIMER } from '@/lib/posture/educational-copy';
import { getScoreBand } from '@/lib/posture/thresholds';
import type { DeviationId } from '@/lib/posture/types';

export interface CompareClientProps {
  summaries?: AssessmentSummary[];
  assessmentsList?: AssessmentSummary[];
  initialBaseline: AssessmentDetail | null;
  initialFollowUp: AssessmentDetail | null;
  initialComparison: AssessmentComparison | null;
}

const SCORE_BAND_COLOR: Record<'green' | 'amber' | 'red', string> = {
  green: '#16A34A',
  amber: '#D98A16',
  red: '#DC2626',
};

const DELTA_STATUS_STYLES: Record<
  DeviationComparisonStatus,
  { badge: string; label: string }
> = {
  improved: {
    badge: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    label: 'Improved',
  },
  unchanged: {
    badge: 'bg-slate-100 text-slate-600 ring-slate-200',
    label: 'Unchanged',
  },
  worsened: {
    badge: 'bg-red-50 text-red-700 ring-red-200',
    label: 'Worsened',
  },
};

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

function formatOptionLabel(item: {
  label: string | null;
  takenAt: string;
  overallScore: number;
}): string {
  const title = item.label?.trim() || 'Untitled Assessment';
  return `${title} — ${formatShortDate(item.takenAt)} (${item.overallScore.toFixed(1)}%)`;
}

function computeDaysApart(isoA: string, isoB: string): number | null {
  const tA = new Date(isoA).getTime();
  const tB = new Date(isoB).getTime();
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  return Math.round(Math.abs(tB - tA) / (1000 * 60 * 60 * 24));
}

function pickInitialSelectedDeviation(
  comparison: AssessmentComparison | null,
): DeviationId | null {
  if (!comparison || comparison.deviations.length === 0) return null;
  const improved = comparison.deviations
    .filter((d) => d.status === 'improved')
    .sort((a, b) => a.absDeltaDeg - b.absDeltaDeg);
  if (improved.length > 0) return improved[0].id;

  const changed = [...comparison.deviations].sort(
    (a, b) => Math.abs(b.absDeltaDeg) - Math.abs(a.absDeltaDeg),
  );
  return changed[0]?.id ?? comparison.deviations[0].id;
}

export function CompareClient({
  summaries,
  assessmentsList,
  initialBaseline,
  initialFollowUp,
  initialComparison,
}: CompareClientProps) {
  const assessmentOptions = useMemo(() => {
    const provided = summaries ?? assessmentsList ?? [];
    if (provided.length > 0) return provided;
    const fallback: AssessmentSummary[] = [];
    if (initialFollowUp) {
      fallback.push({
        id: initialFollowUp.id,
        takenAt: initialFollowUp.takenAt,
        label: initialFollowUp.label,
        notes: initialFollowUp.notes,
        overallScore: initialFollowUp.overallScore,
        deviationsCount: initialFollowUp.deviationsCount,
        frontThumbnailUrl: initialFollowUp.views.front.photoUrl,
      });
    }
    if (initialBaseline && initialBaseline.id !== initialFollowUp?.id) {
      fallback.push({
        id: initialBaseline.id,
        takenAt: initialBaseline.takenAt,
        label: initialBaseline.label,
        notes: initialBaseline.notes,
        overallScore: initialBaseline.overallScore,
        deviationsCount: initialBaseline.deviationsCount,
        frontThumbnailUrl: initialBaseline.views.front.photoUrl,
      });
    }
    return fallback;
  }, [summaries, assessmentsList, initialBaseline, initialFollowUp]);

  const [baseline, setBaseline] = useState<AssessmentDetail | null>(initialBaseline);
  const [followUp, setFollowUp] = useState<AssessmentDetail | null>(initialFollowUp);
  const [comparison, setComparison] = useState<AssessmentComparison | null>(
    initialComparison,
  );
  const [baselineId, setBaselineId] = useState<string>(initialBaseline?.id ?? '');
  const [followUpId, setFollowUpId] = useState<string>(initialFollowUp?.id ?? '');
  const [selectedId, setSelectedId] = useState<DeviationId | null>(() =>
    pickInitialSelectedDeviation(initialComparison),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const biggestImprovement = useMemo<DeviationDelta | null>(() => {
    if (!comparison) return null;
    const improved = comparison.deviations
      .filter((d) => d.status === 'improved')
      .sort((a, b) => a.absDeltaDeg - b.absDeltaDeg);
    return improved[0] ?? null;
  }, [comparison]);

  async function loadComparison(nextA: string, nextB: string) {
    if (!nextA || !nextB) return;
    setBaselineId(nextA);
    setFollowUpId(nextB);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/assessments/compare?a=${encodeURIComponent(nextA)}&b=${encodeURIComponent(nextB)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || 'Failed to load assessment comparison');
      }
      const data = (await res.json()) as CompareAssessmentsResult;
      setBaseline(data.baseline);
      setFollowUp(data.followUp);
      setComparison(data.comparison);
      setSelectedId((prev) =>
        prev && data.comparison.deviations.some((d) => d.id === prev)
          ? prev
          : pickInitialSelectedDeviation(data.comparison),
      );
      if (typeof window !== 'undefined') {
        const nextUrl = `/compare?a=${encodeURIComponent(nextA)}&b=${encodeURIComponent(nextB)}`;
        window.history.replaceState(null, '', nextUrl);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load assessment comparison',
      );
    } finally {
      setLoading(false);
    }
  }

  // Empty / Single-assessment guidance state
  if (!baseline || !followUp || !comparison) {
    const count = assessmentOptions.length;
    const singleAssessment = count === 1 ? assessmentOptions[0] : null;
    return (
      <main className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6 lg:px-8">
        <section className="rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center shadow-xs sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#10B981]">
            <GitCompareArrows className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#0F172A]">
            Compare Posture Over Time
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[#64748B]">
            {count === 1
              ? 'You currently have 1 saved posture assessment. Record at least 2 assessments to track score changes and compare deviations side by side.'
              : 'You need at least 2 assessments to compare posture trends, angle deltas, and side-by-side annotated photos.'}
          </p>

          {singleAssessment ? (
            <div className="mx-auto mt-6 flex max-w-md items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-left">
              <div className="flex min-w-0 items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={singleAssessment.frontThumbnailUrl}
                  alt="Existing assessment front thumbnail"
                  className="h-14 w-11 shrink-0 rounded-lg border border-[#E2E8F0] object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#0F172A]">
                    {singleAssessment.label || 'Untitled Assessment'}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {formatShortDate(singleAssessment.takenAt)} ·{' '}
                    {singleAssessment.overallScore.toFixed(1)}%
                  </p>
                </div>
              </div>
              <Link
                href={`/assessments/${singleAssessment.id}`}
                className="shrink-0 text-xs font-semibold text-[#10B981] hover:text-emerald-700"
              >
                View Report
              </Link>
            </div>
          ) : null}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/assessments/new"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Assessment
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
            >
              Back to Dashboard
            </Link>
          </div>
        </section>

        <footer className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 text-center text-xs text-[#64748B]">
          <p>{NON_DIAGNOSTIC_DISCLAIMER}</p>
        </footer>
      </main>
    );
  }

  const daysApart = computeDaysApart(baseline.takenAt, followUp.takenAt);
  const selectedDelta =
    comparison.deviations.find((d) => d.id === selectedId) ??
    comparison.deviations[0] ??
    null;

  const baseSelectedDev = selectedDelta
    ? baseline.deviations.find((d) => d.id === selectedDelta.id) ?? null
    : null;
  const followSelectedDev = selectedDelta
    ? followUp.deviations.find((d) => d.id === selectedDelta.id) ?? null
    : null;

  const scoreDeltaPositive = comparison.scoreDelta > 0;
  const scoreDeltaNegative = comparison.scoreDelta < 0;
  const scoreDeltaFormatted = `${comparison.scoreDelta > 0 ? '+' : ''}${comparison.scoreDelta.toFixed(1)}%`;

  const devDeltaImproved = comparison.deviationsCountDelta < 0;
  const devDeltaWorsened = comparison.deviationsCountDelta > 0;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Page Header & Selectors */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Side-by-Side Comparison
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              Compare any two assessments across all 10 postural checks with exact degree deltas.
            </p>
          </div>
          {loading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-[#475569]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Updating...
            </span>
          ) : null}
        </div>

        {/* Two dropdown selectors (Baseline vs Current) */}
        <div className="mt-5 grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
          <div>
            <label
              htmlFor="compare-baseline-select"
              className="block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
            >
              Baseline
            </label>
            <select
              id="compare-baseline-select"
              value={baselineId}
              disabled={loading || assessmentOptions.length === 0}
              onChange={(e) => loadComparison(e.target.value, followUpId)}
              className="mt-1.5 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F172A] focus:border-[#10B981] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
            >
              {assessmentOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {formatOptionLabel(item)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => loadComparison(followUpId, baselineId)}
            disabled={loading || !baselineId || !followUpId || baselineId === followUpId}
            aria-label="Swap assessments"
            title="Swap assessments"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-50"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            <span className="md:sr-only">Swap</span>
          </button>

          <div>
            <label
              htmlFor="compare-current-select"
              className="block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
            >
              Current
            </label>
            <select
              id="compare-current-select"
              value={followUpId}
              disabled={loading || assessmentOptions.length === 0}
              onChange={(e) => loadComparison(baselineId, e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F172A] focus:border-[#10B981] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
            >
              {assessmentOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {formatOptionLabel(item)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? (
          <p role="alert" className="mt-3 text-xs font-medium text-red-600">
            {error}
          </p>
        ) : null}
      </section>

      {/* 3-Card KPI Summary Row */}
      <section
        aria-label="Comparison summary metrics"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        {/* KPI 1: Overall Score Delta */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Overall Score
            </span>
            <span
              data-testid="score-delta-pill"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                scoreDeltaPositive
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : scoreDeltaNegative
                    ? 'bg-red-50 text-red-700 ring-red-200'
                    : 'bg-slate-100 text-slate-600 ring-slate-200'
              }`}
            >
              {scoreDeltaPositive ? (
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : scoreDeltaNegative ? (
                <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {scoreDeltaFormatted}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-xl font-semibold text-[#64748B]">
              {baseline.overallScore.toFixed(1)}%
            </span>
            <ArrowRight className="h-4 w-4 text-[#94A3B8]" aria-hidden="true" />
            <span
              className="text-3xl font-bold tracking-tight"
              style={{
                color: SCORE_BAND_COLOR[getScoreBand(followUp.overallScore)],
              }}
            >
              {followUp.overallScore.toFixed(1)}%
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {daysApart !== null
              ? `${daysApart} ${daysApart === 1 ? 'day' : 'days'} between captures`
              : `${formatShortDate(baseline.takenAt)} → ${formatShortDate(followUp.takenAt)}`}
          </p>
        </div>

        {/* KPI 2: Deviations Found Delta */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Deviations Found
            </span>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                devDeltaImproved
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : devDeltaWorsened
                    ? 'bg-red-50 text-red-700 ring-red-200'
                    : 'bg-slate-100 text-slate-600 ring-slate-200'
              }`}
            >
              {comparison.deviationsCountDelta > 0
                ? `+${comparison.deviationsCountDelta}`
                : comparison.deviationsCountDelta}
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold tracking-tight text-[#0F172A]">
              {baseline.deviationsCount} → {followUp.deviationsCount}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {devDeltaImproved
              ? `${Math.abs(comparison.deviationsCountDelta)} fewer detected checks`
              : devDeltaWorsened
                ? `${comparison.deviationsCountDelta} additional detected checks`
                : 'Same number of detected checks'}
          </p>
        </div>

        {/* KPI 3: Biggest Improvement */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Biggest Improvement
            </span>
            <Award className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          </div>
          {biggestImprovement ? (
            <button
              type="button"
              onClick={() => setSelectedId(biggestImprovement.id)}
              className="mt-3 block w-full text-left focus:outline-none"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-lg font-bold text-[#0F172A] hover:text-[#10B981]">
                  {biggestImprovement.title}
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  {formatSignedDeg(biggestImprovement.absDeltaDeg)}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-[#64748B]">
                {biggestImprovement.baselineAbsDeg.toFixed(1)}° →{' '}
                {biggestImprovement.followUpAbsDeg.toFixed(1)}° magnitude
              </p>
            </button>
          ) : (
            <div className="mt-3">
              <p className="text-lg font-bold text-[#0F172A]">Stable alignment</p>
              <p className="mt-1.5 text-xs text-[#64748B]">
                No check reduced by 0.5° or more between these captures.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 2-Column Split: Left = 10-Row Deviation Changes Table, Right = Visual Comparison Card */}
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: 10-row Deviation Changes table */}
        <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs lg:col-span-6">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC]/80 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Deviation Changes
            </h2>
            <span className="text-xs text-[#64748B]">
              Select a row to inspect photos
            </span>
          </div>

          <div className="overflow-x-auto">
            <table
              data-testid="deviation-changes-table"
              className="w-full border-collapse text-left text-sm"
            >
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="px-4 py-2.5">Deviation</th>
                  <th className="px-3 py-2.5 text-right">Baseline</th>
                  <th className="px-3 py-2.5 text-right">Current</th>
                  <th className="px-4 py-2.5 text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {comparison.deviations.map((row) => {
                  const isSelected = selectedDelta?.id === row.id;
                  const statusMeta = DELTA_STATUS_STYLES[row.status];
                  return (
                    <tr
                      key={row.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => setSelectedId(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(row.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus:outline-none focus-visible:bg-emerald-50/70 ${
                        isSelected
                          ? 'bg-emerald-50/60 ring-1 ring-inset ring-emerald-200'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#0F172A]">{row.title}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {SEVERITY_LABELS[row.baselineSeverity]} →{' '}
                          {SEVERITY_LABELS[row.followUpSeverity]}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-[#475569]">
                        {formatSignedDeg(row.baselineDeg)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#0F172A]">
                        {formatSignedDeg(row.followUpDeg)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusMeta.badge}`}
                        >
                          <span className="font-mono">
                            {formatSignedDeg(row.absDeltaDeg)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{statusMeta.label}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Visual Comparison Card */}
        <div
          data-testid="visual-comparison-card"
          className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs lg:sticky lg:top-20 lg:col-span-6"
        >
          {selectedDelta && baseSelectedDev && followSelectedDev ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/80 px-5 py-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Visual Comparison
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold text-[#0F172A]">
                    {selectedDelta.title}
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
                    DELTA_STATUS_STYLES[selectedDelta.status].badge
                  }`}
                >
                  <span className="font-mono">
                    {formatSignedDeg(selectedDelta.absDeltaDeg)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{DELTA_STATUS_STYLES[selectedDelta.status].label}</span>
                </span>
              </div>

              <div className="space-y-4 p-5">
                {/* Side-by-side Annotated Photos */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Baseline photo */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        Baseline ({formatShortDate(baseline.takenAt)})
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${
                          SEVERITY_BADGE_CLASSES[baseSelectedDev.severity]
                        }`}
                      >
                        {formatSignedDeg(baseSelectedDev.metricDeg)}
                      </span>
                    </div>
                    <div className="flex h-[320px] items-center justify-center overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                      <AnnotatedPhoto
                        src={baseline.views[baseSelectedDev.primaryView].photoUrl}
                        alt={`Baseline ${selectedDelta.title} (${VIEW_DISPLAY_LABELS[baseSelectedDev.primaryView]})`}
                        imageWidth={baseline.views[baseSelectedDev.primaryView].imageWidth}
                        imageHeight={baseline.views[baseSelectedDev.primaryView].imageHeight}
                        overlays={baseSelectedDev.overlays}
                        className="max-h-full max-w-full"
                      />
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      {VIEW_DISPLAY_LABELS[baseSelectedDev.primaryView]} ·{' '}
                      {SEVERITY_LABELS[baseSelectedDev.severity]}
                    </p>
                  </div>

                  {/* Current / Follow-up photo */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        Current ({formatShortDate(followUp.takenAt)})
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${
                          SEVERITY_BADGE_CLASSES[followSelectedDev.severity]
                        }`}
                      >
                        {formatSignedDeg(followSelectedDev.metricDeg)}
                      </span>
                    </div>
                    <div className="flex h-[320px] items-center justify-center overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                      <AnnotatedPhoto
                        src={followUp.views[followSelectedDev.primaryView].photoUrl}
                        alt={`Current ${selectedDelta.title} (${VIEW_DISPLAY_LABELS[followSelectedDev.primaryView]})`}
                        imageWidth={followUp.views[followSelectedDev.primaryView].imageWidth}
                        imageHeight={followUp.views[followSelectedDev.primaryView].imageHeight}
                        overlays={followSelectedDev.overlays}
                        className="max-h-full max-w-full"
                      />
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      {VIEW_DISPLAY_LABELS[followSelectedDev.primaryView]} ·{' '}
                      {SEVERITY_LABELS[followSelectedDev.severity]}
                    </p>
                  </div>
                </div>

                {/* Finding notes comparison */}
                <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Baseline Finding
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {baseSelectedDev.findingText}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Current Finding
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {followSelectedDev.findingText}
                    </p>
                  </div>
                </div>

                {/* Quick links to full reports */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-xs">
                  <Link
                    href={`/assessments/${baseline.id}`}
                    className="font-semibold text-[#475569] hover:text-[#0F172A]"
                  >
                    Open Baseline Report →
                  </Link>
                  <Link
                    href={`/assessments/${followUp.id}`}
                    className="font-semibold text-[#10B981] hover:text-emerald-700"
                  >
                    Open Current Report →
                  </Link>
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-sm text-[#64748B]">
              Select any deviation row to inspect annotated photos side by side.
            </div>
          )}
        </div>
      </section>

      {/* Verbatim Non-Diagnostic Disclaimer Footer */}
      <footer className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 text-center text-xs text-[#64748B]">
        <p>{NON_DIAGNOSTIC_DISCLAIMER}</p>
      </footer>
    </main>
  );
}
