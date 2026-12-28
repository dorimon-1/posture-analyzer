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
import { useI18n } from '@/components/i18n/I18nProvider';
import { AnnotatedPhoto } from '@/components/posture/AnnotatedPhoto';
import {
  formatSignedDeg,
  SEVERITY_BADGE_CLASSES,
} from '@/components/report/DeviationCard';
import type {
  AssessmentDetail,
  AssessmentSummary,
  CompareAssessmentsResult,
} from '@/lib/api/assessment-schemas';
import {
  formatLocalizedDate,
  getLocalizedDeviationTitle,
  getLocalizedFindingText,
  getLocalizedSeverityLabel,
  getLocalizedViewLabel,
  interpolate,
} from '@/lib/i18n/locales';
import type {
  AssessmentComparison,
  DeviationComparisonStatus,
  DeviationDelta,
} from '@/lib/posture/compare';
import { computeBodyCropRect } from '@/lib/posture/body-crop';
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

const DELTA_STATUS_BADGE_CLASSES: Record<DeviationComparisonStatus, string> = {
  improved: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  unchanged: 'bg-slate-100 text-slate-600 ring-slate-200',
  worsened: 'bg-red-50 text-red-700 ring-red-200',
};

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
  const { locale, dir, messages } = useI18n();
  const arrowGlyph = dir === 'rtl' ? '←' : '→';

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

  function formatShortDate(iso: string): string {
    return formatLocalizedDate(iso, locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function formatOptionLabel(item: {
    label: string | null;
    takenAt: string;
    overallScore: number;
  }): string {
    const title = item.label?.trim() || messages.common.untitledAssessment;
    return `${title} — ${formatShortDate(item.takenAt)} (${item.overallScore.toFixed(1)}%)`;
  }

  function getDeltaLocalizedTitle(rowId: DeviationId): string {
    const b = baseline?.deviations.find((d) => d.id === rowId);
    const f = followUp?.deviations.find((d) => d.id === rowId);
    const direction = f?.detected
      ? f.direction
      : b?.detected
        ? b.direction
        : (f?.direction ?? 'neutral');
    return getLocalizedDeviationTitle(rowId, direction, locale);
  }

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
        throw new Error(body?.error || messages.compare.loadError);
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
        err instanceof Error ? err.message : messages.compare.loadError,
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
            {messages.compare.emptyTitle}
          </h1>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[#64748B]">
            {count === 1
              ? messages.compare.emptySingleBody
              : messages.compare.emptyZeroBody}
          </p>

          {singleAssessment ? (
            <div className="mx-auto mt-6 flex max-w-md items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-start">
              <div className="flex min-w-0 items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={singleAssessment.frontThumbnailUrl}
                  alt={messages.compare.existingThumbAlt}
                  className="h-14 w-11 shrink-0 rounded-lg border border-[#E2E8F0] object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#0F172A]">
                    {singleAssessment.label || messages.common.untitledAssessment}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {formatShortDate(singleAssessment.takenAt)} ·{' '}
                    <span dir="ltr">{singleAssessment.overallScore.toFixed(1)}%</span>
                  </p>
                </div>
              </div>
              <Link
                href={`/assessments/${singleAssessment.id}`}
                className="shrink-0 text-xs font-semibold text-[#10B981] hover:text-emerald-700"
              >
                {messages.compare.viewReport}
              </Link>
            </div>
          ) : null}

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/assessments/new"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {messages.common.newAssessment}
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
            >
              {messages.common.backToDashboard}
            </Link>
          </div>
        </section>

        <footer className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 text-center text-xs text-[#64748B]">
          <p>{messages.posture.disclaimer}</p>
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

  const selectedTitle = selectedDelta ? getDeltaLocalizedTitle(selectedDelta.id) : '';

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Page Header & Selectors */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              {messages.compare.title}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              {messages.compare.subtitle}
            </p>
          </div>
          {loading ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-[#475569]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {messages.common.updating}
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
              {messages.compare.baseline}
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
            aria-label={messages.compare.swapAssessments}
            title={messages.compare.swapAssessments}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#475569] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-50"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            <span className="md:sr-only">{messages.common.swap}</span>
          </button>

          <div>
            <label
              htmlFor="compare-current-select"
              className="block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
            >
              {messages.compare.current}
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
        aria-label={messages.compare.summaryMetricsAria}
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        {/* KPI 1: Overall Score Delta */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              {messages.compare.overallScore}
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
              <span dir="ltr">{scoreDeltaFormatted}</span>
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span dir="ltr" className="text-xl font-semibold text-[#64748B]">
              {baseline.overallScore.toFixed(1)}%
            </span>
            <ArrowRight
              className={`h-4 w-4 text-[#94A3B8] ${dir === 'rtl' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
            <span
              dir="ltr"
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
              ? interpolate(
                  daysApart === 1
                    ? messages.compare.daysApartSingular
                    : messages.compare.daysApartPlural,
                  { count: daysApart },
                )
              : `${formatShortDate(baseline.takenAt)} ${arrowGlyph} ${formatShortDate(followUp.takenAt)}`}
          </p>
        </div>

        {/* KPI 2: Deviations Found Delta */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              {messages.compare.deviationsFound}
            </span>
            <span
              dir="ltr"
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
              {baseline.deviationsCount} {arrowGlyph} {followUp.deviationsCount}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {devDeltaImproved
              ? interpolate(messages.compare.fewerChecks, {
                  count: Math.abs(comparison.deviationsCountDelta),
                })
              : devDeltaWorsened
                ? interpolate(messages.compare.additionalChecks, {
                    count: comparison.deviationsCountDelta,
                  })
                : messages.compare.sameChecks}
          </p>
        </div>

        {/* KPI 3: Biggest Improvement */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              {messages.compare.biggestImprovement}
            </span>
            <Award className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          </div>
          {biggestImprovement ? (
            <button
              type="button"
              onClick={() => setSelectedId(biggestImprovement.id)}
              className="mt-3 block w-full text-start focus:outline-none"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-lg font-bold text-[#0F172A] hover:text-[#10B981]">
                  {getDeltaLocalizedTitle(biggestImprovement.id)}
                </span>
                <span
                  dir="ltr"
                  className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200"
                >
                  {formatSignedDeg(biggestImprovement.absDeltaDeg)}
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-[#64748B]">
                {interpolate(messages.compare.magnitudeRange, {
                  from: biggestImprovement.baselineAbsDeg.toFixed(1),
                  to: biggestImprovement.followUpAbsDeg.toFixed(1),
                })}
              </p>
            </button>
          ) : (
            <div className="mt-3">
              <p className="text-lg font-bold text-[#0F172A]">
                {messages.compare.stableAlignment}
              </p>
              <p className="mt-1.5 text-xs text-[#64748B]">
                {messages.compare.noCheckReduced}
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
              {messages.compare.deviationChanges}
            </h2>
            <span className="text-xs text-[#64748B]">
              {messages.compare.selectRowHint}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table
              data-testid="deviation-changes-table"
              className="w-full border-collapse text-start text-sm"
            >
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="px-4 py-2.5 text-start">{messages.compare.tableDeviation}</th>
                  <th className="px-3 py-2.5 text-end">{messages.compare.tableBaseline}</th>
                  <th className="px-3 py-2.5 text-end">{messages.compare.tableCurrent}</th>
                  <th className="px-4 py-2.5 text-end">{messages.compare.tableDelta}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {comparison.deviations.map((row) => {
                  const isSelected = selectedDelta?.id === row.id;
                  const statusBadge = DELTA_STATUS_BADGE_CLASSES[row.status];
                  const statusLabel = messages.compare.status[row.status];
                  const localizedRowTitle = getDeltaLocalizedTitle(row.id);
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
                        <div className="font-medium text-[#0F172A]">{localizedRowTitle}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {getLocalizedSeverityLabel(row.baselineSeverity, locale)} {arrowGlyph}{' '}
                          {getLocalizedSeverityLabel(row.followUpSeverity, locale)}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-end font-mono text-xs text-[#475569]">
                        <span dir="ltr">{formatSignedDeg(row.baselineDeg)}</span>
                      </td>
                      <td className="px-3 py-3 text-end font-mono text-xs font-semibold text-[#0F172A]">
                        <span dir="ltr">{formatSignedDeg(row.followUpDeg)}</span>
                      </td>
                      <td className="px-4 py-3 text-end">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusBadge}`}
                        >
                          <span dir="ltr" className="font-mono">
                            {formatSignedDeg(row.absDeltaDeg)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{statusLabel}</span>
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
                    {messages.compare.visualComparison}
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold text-[#0F172A]">
                    {selectedTitle}
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
                    DELTA_STATUS_BADGE_CLASSES[selectedDelta.status]
                  }`}
                >
                  <span dir="ltr" className="font-mono">
                    {formatSignedDeg(selectedDelta.absDeltaDeg)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{messages.compare.status[selectedDelta.status]}</span>
                </span>
              </div>

              <div className="space-y-4 p-5">
                {/* Side-by-side Annotated Photos */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Baseline photo */}
                  {(() => {
                    const baseView = baseline.views[baseSelectedDev.primaryView];
                    const baseCropRect = computeBodyCropRect(
                      baseView.autoLandmarks,
                      baseView.imageWidth,
                      baseView.imageHeight,
                    );
                    return (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#0F172A]">
                            {interpolate(messages.compare.baselineDate, {
                              date: formatShortDate(baseline.takenAt),
                            })}
                          </span>
                          <span
                            dir="ltr"
                            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${
                              SEVERITY_BADGE_CLASSES[baseSelectedDev.severity]
                            }`}
                          >
                            {formatSignedDeg(baseSelectedDev.metricDeg)}
                          </span>
                        </div>
                        <div className="flex h-[320px] items-center justify-center overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                          <AnnotatedPhoto
                            src={baseView.photoUrl}
                            alt={interpolate(messages.compare.baselinePhotoAlt, {
                              title: selectedTitle,
                              view: getLocalizedViewLabel(
                                baseSelectedDev.primaryView,
                                locale,
                                'display',
                              ),
                            })}
                            imageWidth={baseView.imageWidth}
                            imageHeight={baseView.imageHeight}
                            overlays={baseSelectedDev.overlays}
                            cropRect={baseCropRect}
                            className={
                              baseCropRect ? 'h-full max-w-full' : 'max-h-full max-w-full'
                            }
                          />
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          {getLocalizedViewLabel(baseSelectedDev.primaryView, locale, 'display')} ·{' '}
                          {getLocalizedSeverityLabel(baseSelectedDev.severity, locale)}
                        </p>
                      </div>
                    );
                  })()}

                  {/* Current / Follow-up photo */}
                  {(() => {
                    const followView = followUp.views[followSelectedDev.primaryView];
                    const followCropRect = computeBodyCropRect(
                      followView.autoLandmarks,
                      followView.imageWidth,
                      followView.imageHeight,
                    );
                    return (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#0F172A]">
                            {interpolate(messages.compare.currentDate, {
                              date: formatShortDate(followUp.takenAt),
                            })}
                          </span>
                          <span
                            dir="ltr"
                            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${
                              SEVERITY_BADGE_CLASSES[followSelectedDev.severity]
                            }`}
                          >
                            {formatSignedDeg(followSelectedDev.metricDeg)}
                          </span>
                        </div>
                        <div className="flex h-[320px] items-center justify-center overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
                          <AnnotatedPhoto
                            src={followView.photoUrl}
                            alt={interpolate(messages.compare.currentPhotoAlt, {
                              title: selectedTitle,
                              view: getLocalizedViewLabel(
                                followSelectedDev.primaryView,
                                locale,
                                'display',
                              ),
                            })}
                            imageWidth={followView.imageWidth}
                            imageHeight={followView.imageHeight}
                            overlays={followSelectedDev.overlays}
                            cropRect={followCropRect}
                            className={
                              followCropRect ? 'h-full max-w-full' : 'max-h-full max-w-full'
                            }
                          />
                        </div>
                        <p className="text-[11px] text-[#64748B]">
                          {getLocalizedViewLabel(followSelectedDev.primaryView, locale, 'display')} ·{' '}
                          {getLocalizedSeverityLabel(followSelectedDev.severity, locale)}
                        </p>
                      </div>
                    );
                  })()}
                </div>

                {/* Finding notes comparison */}
                <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      {messages.compare.baselineFinding}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {getLocalizedFindingText(
                        baseSelectedDev.id,
                        baseSelectedDev.direction,
                        locale,
                        baseSelectedDev.findingText,
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      {messages.compare.currentFinding}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                      {getLocalizedFindingText(
                        followSelectedDev.id,
                        followSelectedDev.direction,
                        locale,
                        followSelectedDev.findingText,
                      )}
                    </p>
                  </div>
                </div>

                {/* Quick links to full reports */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3 text-xs">
                  <Link
                    href={`/assessments/${baseline.id}`}
                    className="font-semibold text-[#475569] hover:text-[#0F172A]"
                  >
                    {messages.compare.openBaselineReport}
                  </Link>
                  <Link
                    href={`/assessments/${followUp.id}`}
                    className="font-semibold text-[#10B981] hover:text-emerald-700"
                  >
                    {messages.compare.openCurrentReport}
                  </Link>
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-sm text-[#64748B]">
              {messages.compare.selectRowEmpty}
            </div>
          )}
        </div>
      </section>

      {/* Verbatim Non-Diagnostic Disclaimer Footer */}
      <footer className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 text-center text-xs text-[#64748B]">
        <p>{messages.posture.disclaimer}</p>
      </footer>
    </main>
  );
}
