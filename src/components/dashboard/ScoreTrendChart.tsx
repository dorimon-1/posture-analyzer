'use client';

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { TrendPoint } from '@/lib/api/assessment-schemas';
import { formatLocalizedDate, interpolate } from '@/lib/i18n/locales';
import { getScoreBand } from '@/lib/posture/thresholds';
import { useI18n } from '@/components/i18n/I18nProvider';

export interface ScoreTrendChartProps {
  points: TrendPoint[];
  onSelectAssessment?: (id: string) => void;
}

const CHART_WIDTH = 640;
const CHART_HEIGHT = 260;
const PLOT_LEFT = 48;
const PLOT_RIGHT = 24;
const PLOT_TOP = 28;
const PLOT_BOTTOM = 44;
const PLOT_WIDTH = CHART_WIDTH - PLOT_LEFT - PLOT_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PLOT_TOP - PLOT_BOTTOM;
const PLOT_BOTTOM_Y = PLOT_TOP + PLOT_HEIGHT;

const BAND_COLORS = {
  green: {
    hex: '#10B981',
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  amber: {
    hex: '#D98A16',
    badge: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  red: {
    hex: '#EF4444',
    badge: 'bg-red-50 text-red-700 ring-red-200',
  },
} as const;

const Y_GRIDLINES = [
  { value: 100, label: '100%', stroke: '#E2E8F0', labelColor: '#64748B', dash: '3 4' },
  { value: 85, label: '85%', stroke: '#A7F3D0', labelColor: '#059669', dash: '4 4' },
  { value: 65, label: '65%', stroke: '#FDE68A', labelColor: '#B45309', dash: '4 4' },
  { value: 50, label: '50%', stroke: '#E2E8F0', labelColor: '#64748B', dash: '3 4' },
  { value: 0, label: '0%', stroke: '#E2E8F0', labelColor: '#64748B', dash: undefined },
] as const;

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function yForScore(score: number): number {
  const clamped = clampScore(score);
  return PLOT_TOP + ((100 - clamped) / 100) * PLOT_HEIGHT;
}

interface PlottedPoint {
  point: TrendPoint;
  cx: number;
  cy: number;
  score: number;
  band: 'green' | 'amber' | 'red';
  shortDate: string;
  fullDate: string;
}

/**
 * Monotone cubic interpolation (Fritsch-Carlson) so the line stays smooth
 * without overshooting the 0–100% chart bounds.
 */
function buildSmoothLinePath(coords: Array<{ cx: number; cy: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) {
    return `M ${coords[0].cx.toFixed(2)} ${coords[0].cy.toFixed(2)}`;
  }
  if (coords.length === 2) {
    return `M ${coords[0].cx.toFixed(2)} ${coords[0].cy.toFixed(2)} L ${coords[1].cx.toFixed(2)} ${coords[1].cy.toFixed(2)}`;
  }

  const n = coords.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(coords[i + 1].cx - coords[i].cx, 1e-4);
    const d = coords[i + 1].cy - coords[i].cy;
    dx.push(h);
    dy.push(d);
    slopes.push(d / h);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  let path = `M ${coords[0].cx.toFixed(2)} ${coords[0].cy.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const h = dx[i];
    const cp1x = p0.cx + h / 3;
    const cp1y = Math.max(PLOT_TOP, Math.min(PLOT_BOTTOM_Y, p0.cy + (tangents[i] * h) / 3));
    const cp2x = p1.cx - h / 3;
    const cp2y = Math.max(PLOT_TOP, Math.min(PLOT_BOTTOM_Y, p1.cy - (tangents[i + 1] * h) / 3));
    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.cx.toFixed(2)} ${p1.cy.toFixed(2)}`;
  }

  return path;
}

export function ScoreTrendChart({ points, onSelectAssessment }: ScoreTrendChartProps) {
  const router = useRouter();
  const { locale, messages } = useI18n();
  const gradientId = useId().replace(/:/g, '');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const sortedPoints = useMemo(() => {
    return [...points].sort((a, b) => {
      const ta = new Date(a.takenAt).getTime();
      const tb = new Date(b.takenAt).getTime();
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return ta - tb;
    });
  }, [points]);

  const includeYear = useMemo(() => {
    const years = new Set(
      sortedPoints
        .map((p) => new Date(p.takenAt).getUTCFullYear())
        .filter((y) => Number.isFinite(y)),
    );
    return years.size > 1;
  }, [sortedPoints]);

  const plotted = useMemo<PlottedPoint[]>(() => {
    const count = sortedPoints.length;
    return sortedPoints.map((point, index) => {
      const score = clampScore(point.overallScore);
      const cx =
        count <= 1
          ? PLOT_LEFT + PLOT_WIDTH / 2
          : PLOT_LEFT + (index / (count - 1)) * PLOT_WIDTH;
      const cy = yForScore(score);
      return {
        point,
        cx,
        cy,
        score,
        band: getScoreBand(score),
        shortDate: formatLocalizedDate(point.takenAt, locale, {
          month: 'short',
          day: 'numeric',
          ...(includeYear ? { year: '2-digit' } : {}),
          timeZone: 'UTC',
        }),
        fullDate: formatLocalizedDate(point.takenAt, locale),
      };
    });
  }, [sortedPoints, includeYear, locale]);

  const linePath = useMemo(() => buildSmoothLinePath(plotted), [plotted]);

  const areaPath = useMemo(() => {
    if (plotted.length < 2 || !linePath) return '';
    const first = plotted[0];
    const last = plotted[plotted.length - 1];
    return `${linePath} L ${last.cx.toFixed(2)} ${PLOT_BOTTOM_Y.toFixed(2)} L ${first.cx.toFixed(2)} ${PLOT_BOTTOM_Y.toFixed(2)} Z`;
  }, [plotted, linePath]);

  const trendDelta = useMemo(() => {
    if (plotted.length < 2) return null;
    const first = plotted[0].score;
    const last = plotted[plotted.length - 1].score;
    return Math.round((last - first) * 10) / 10;
  }, [plotted]);

  const activePoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < plotted.length
      ? plotted[activeIndex]
      : null;

  function handlePointSelect(id: string) {
    if (onSelectAssessment) {
      onSelectAssessment(id);
    } else {
      router.push(`/assessments/${id}`);
    }
  }

  const labelStep = plotted.length > 7 ? Math.ceil(plotted.length / 6) : 1;

  return (
    <section
      aria-label={messages.dashboard.trend.sectionAria}
      className="flex h-full flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            {messages.dashboard.trend.eyebrow}
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#0F172A]">
            {messages.dashboard.trend.title}
          </h2>
        </div>

        {trendDelta !== null ? (
          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ring-1 ring-inset ${
              trendDelta > 0
                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                : trendDelta < 0
                  ? 'bg-red-50 text-red-700 ring-red-200'
                  : 'bg-slate-100 text-slate-700 ring-slate-200'
            }`}
          >
            {trendDelta > 0 ? (
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : trendDelta < 0 ? (
              <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {interpolate(messages.dashboard.trend.ptsOverall, {
                delta: `${trendDelta > 0 ? '+' : ''}${trendDelta.toFixed(1)}`,
              })}
            </span>
          </div>
        ) : plotted.length === 1 ? (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-[#64748B]">
            {messages.dashboard.trend.baselineRecorded}
          </span>
        ) : null}
      </div>

      {plotted.length === 0 ? (
        <div className="my-6 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-6 py-10 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-[#64748B] shadow-xs ring-1 ring-[#E2E8F0]">
            <Activity className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#0F172A]">
            {messages.dashboard.trend.emptyTitle}
          </p>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#64748B]">
            {messages.dashboard.trend.emptyBody}
          </p>
        </div>
      ) : (
        <div className="mt-4 flex flex-1 flex-col justify-between">
          <div className="relative" dir="ltr">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              role="img"
              aria-label={
                plotted.length === 1
                  ? messages.dashboard.trend.chartAriaSingular
                  : interpolate(messages.dashboard.trend.chartAriaPlural, { count: plotted.length })
              }
              className="h-auto w-full overflow-visible select-none"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal dashed gridlines + 65% / 85% reference thresholds */}
              {Y_GRIDLINES.map((grid) => {
                const y = yForScore(grid.value);
                return (
                  <g key={grid.value}>
                    <line
                      x1={PLOT_LEFT}
                      y1={y}
                      x2={CHART_WIDTH - PLOT_RIGHT}
                      y2={y}
                      stroke={grid.stroke}
                      strokeWidth={grid.value === 0 ? 1.25 : 1}
                      strokeDasharray={grid.dash}
                    />
                    <text
                      x={PLOT_LEFT - 10}
                      y={y + 3.5}
                      textAnchor="end"
                      fill={grid.labelColor}
                      fontSize="10.5"
                      fontWeight={grid.value === 85 || grid.value === 65 ? '600' : '500'}
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {grid.label}
                    </text>
                  </g>
                );
              })}

              {/* Subtle vertical guide for active point */}
              {activePoint ? (
                <line
                  x1={activePoint.cx}
                  y1={PLOT_TOP}
                  x2={activePoint.cx}
                  y2={PLOT_BOTTOM_Y}
                  stroke="#CBD5E1"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              ) : null}

              {/* Area gradient fill beneath smooth curve */}
              {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}

              {/* Smooth emerald trend line */}
              {plotted.length >= 2 && linePath ? (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}

              {/* Data points, score labels, and date ticks */}
              {plotted.map((item, idx) => {
                const isActive = activeIndex === idx;
                const bandColor = BAND_COLORS[item.band].hex;
                const showScoreLabel =
                  isActive ||
                  plotted.length <= 6 ||
                  idx === 0 ||
                  idx === plotted.length - 1;
                const showDateLabel =
                  plotted.length <= 7 ||
                  idx % labelStep === 0 ||
                  idx === plotted.length - 1;
                const labelY = item.cy < PLOT_TOP + 22 ? item.cy + 18 : item.cy - 12;

                return (
                  <g key={item.point.id}>
                    {showScoreLabel ? (
                      <text
                        x={item.cx}
                        y={labelY}
                        textAnchor="middle"
                        fill={isActive ? '#0F172A' : '#334155'}
                        fontSize="11"
                        fontWeight="600"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {item.score.toFixed(1)}%
                      </text>
                    ) : null}

                    {showDateLabel ? (
                      <text
                        x={item.cx}
                        y={PLOT_BOTTOM_Y + 22}
                        textAnchor="middle"
                        fill={isActive ? '#0F172A' : '#64748B'}
                        fontSize="10.5"
                        fontWeight={isActive ? '600' : '500'}
                      >
                        {item.shortDate}
                      </text>
                    ) : null}

                    <circle
                      cx={item.cx}
                      cy={item.cy}
                      r={isActive ? 7 : 5.5}
                      fill={bandColor}
                      stroke="#FFFFFF"
                      strokeWidth={isActive ? 3 : 2.25}
                      role="button"
                      tabIndex={0}
                      aria-label={interpolate(messages.dashboard.trend.pointAria, {
                        label: item.point.label || messages.common.untitledAssessment,
                        date: item.fullDate,
                        score: item.score.toFixed(1),
                        count: item.point.deviationsCount,
                        deviationWord:
                          item.point.deviationsCount === 1
                            ? messages.common.deviationSingular
                            : messages.common.deviationPlural,
                      })}
                      className="cursor-pointer outline-none transition-all focus-visible:stroke-[#0F172A]"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseLeave={() => setActiveIndex(null)}
                      onFocus={() => setActiveIndex(idx)}
                      onBlur={() => setActiveIndex(null)}
                      onClick={() => handlePointSelect(item.point.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handlePointSelect(item.point.id);
                        }
                      }}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Interactive detail bar / legend footer */}
          <div className="mt-2 flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFC] px-3.5 py-2 text-xs">
            {activePoint ? (
              <div
                data-testid="trend-tooltip"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#0F172A]"
              >
                <span className="font-semibold">
                  {activePoint.point.label || messages.common.untitledAssessment}
                </span>
                <span className="text-[#64748B]">{activePoint.fullDate}</span>
                <span
                  dir="ltr"
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${BAND_COLORS[activePoint.band].badge}`}
                >
                  {activePoint.score.toFixed(1)}%
                </span>
                <span className="tabular-nums text-[#64748B]">
                  {activePoint.point.deviationsCount}{' '}
                  {activePoint.point.deviationsCount === 1
                    ? messages.common.deviationSingular
                    : messages.common.deviationPlural}
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#64748B]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                  {messages.dashboard.trend.legendOptimal}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#D98A16]" aria-hidden="true" />
                  {messages.dashboard.trend.legendModerate}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
                  {messages.dashboard.trend.legendAttention}
                </span>
              </div>
            )}

            <span className="text-[11px] text-[#64748B]">
              {plotted.length === 1
                ? messages.dashboard.trend.hintSingle
                : messages.dashboard.trend.hintMulti}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
