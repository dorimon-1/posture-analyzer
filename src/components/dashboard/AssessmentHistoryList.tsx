'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowUpDown,
  Camera,
  Download,
  Eye,
  GitCompareArrows,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AssessmentDetail,
  AssessmentSort,
  AssessmentSummary,
  TrendPoint,
} from '@/lib/api/assessment-schemas';
import {
  formatLocalizedDate,
  getLocalizedScoreBandLabel,
  interpolate,
} from '@/lib/i18n/locales';
import { getScoreBand } from '@/lib/posture/thresholds';
import { useI18n } from '@/components/i18n/I18nProvider';

export interface AssessmentHistoryListProps {
  initialItems: AssessmentSummary[];
  initialTotal?: number;
  latestTrend?: TrendPoint[];
}

export interface ExportPdfButtonProps {
  assessmentId: string;
  label?: string;
  className?: string;
}

const SCORE_PILL_STYLES = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
} as const;

const SCORE_DOT_STYLES = {
  green: 'bg-[#10B981]',
  amber: 'bg-[#D98A16]',
  red: 'bg-[#EF4444]',
} as const;

function getTimestamp(iso: string): number {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

async function fetchAndExportPdf(assessmentId: string): Promise<void> {
  const response = await fetch(`/api/assessments/${encodeURIComponent(assessmentId)}`);
  if (!response.ok) {
    throw new Error(`Failed to load assessment for PDF export (${response.status})`);
  }
  const detail = (await response.json()) as AssessmentDetail;
  const { exportAssessmentPdf } = await import('@/lib/pdf/export-pdf');
  await exportAssessmentPdf(detail);
}

export function ExportPdfButton({
  assessmentId,
  label,
  className,
}: ExportPdfButtonProps) {
  const { messages } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buttonLabel = label ?? messages.common.exportPdf;

  async function handleClick() {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      await fetchAndExportPdf(assessmentId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : messages.dashboard.history.exportPdfButtonFailed,
      );
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start">
      <button
        type="button"
        onClick={handleClick}
        disabled={exporting}
        className={
          className ??
          'inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60'
        }
      >
        {exporting ? (
          <Loader2 className="h-4 w-4 animate-spin text-[#64748B]" aria-hidden="true" />
        ) : (
          <Download className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
        )}
        {exporting ? messages.common.exporting : buttonLabel}
      </button>
      {error ? (
        <span role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function AssessmentHistoryList({
  initialItems,
  initialTotal,
  latestTrend,
}: AssessmentHistoryListProps) {
  const router = useRouter();
  const { locale, messages } = useI18n();
  const [items, setItems] = useState<AssessmentSummary[]>(initialItems);
  const [totalCount, setTotalCount] = useState<number>(initialTotal ?? initialItems.length);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<AssessmentSort>('date_desc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exportingById, setExportingById] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setItems(initialItems);
    setTotalCount(initialTotal ?? initialItems.length);
  }, [initialItems, initialTotal]);

  const filteredAndSorted = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const filtered = normalizedQuery
      ? items.filter((item) => {
          const labelMatch = (item.label ?? '').toLowerCase().includes(normalizedQuery);
          const notesMatch = (item.notes ?? '').toLowerCase().includes(normalizedQuery);
          return labelMatch || notesMatch;
        })
      : items;

    return [...filtered].sort((a, b) => {
      switch (sort) {
        case 'date_asc':
          return getTimestamp(a.takenAt) - getTimestamp(b.takenAt);
        case 'score_desc':
          return (
            b.overallScore - a.overallScore ||
            getTimestamp(b.takenAt) - getTimestamp(a.takenAt)
          );
        case 'score_asc':
          return (
            a.overallScore - b.overallScore ||
            getTimestamp(b.takenAt) - getTimestamp(a.takenAt)
          );
        case 'date_desc':
        default:
          return getTimestamp(b.takenAt) - getTimestamp(a.takenAt);
      }
    });
  }, [items, query, sort]);

  const compareSelectedHref = useMemo(() => {
    if (selectedIds.length !== 2) return null;
    const byId = new Map<string, { id: string; takenAt: string }>();
    for (const item of items) {
      byId.set(item.id, item);
    }
    if (latestTrend) {
      for (const tp of latestTrend) {
        if (!byId.has(tp.id)) {
          byId.set(tp.id, tp);
        }
      }
    }
    const first = byId.get(selectedIds[0]);
    const second = byId.get(selectedIds[1]);
    if (!first || !second) {
      return `/compare?a=${encodeURIComponent(selectedIds[0])}&b=${encodeURIComponent(selectedIds[1])}`;
    }
    const [older, newer] =
      getTimestamp(first.takenAt) <= getTimestamp(second.takenAt)
        ? [first, second]
        : [second, first];
    return `/compare?a=${encodeURIComponent(older.id)}&b=${encodeURIComponent(newer.id)}`;
  }, [selectedIds, items, latestTrend]);

  function toggleSelection(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((existing) => existing !== id);
      }
      if (prev.length >= 2) {
        return prev;
      }
      return [...prev, id];
    });
  }

  async function handleExportPdf(id: string) {
    if (exportingById[id]) return;
    setErrorMessage(null);
    setExportingById((prev) => ({ ...prev, [id]: true }));
    try {
      await fetchAndExportPdf(id);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : messages.dashboard.history.exportFailed,
      );
    } finally {
      setExportingById((prev) => ({ ...prev, [id]: false }));
    }
  }

  async function handleConfirmDelete(id: string) {
    if (deletingId) return;
    setErrorMessage(null);
    setDeletingId(id);
    try {
      const response = await fetch(`/api/assessments/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error(`Failed to delete assessment (${response.status})`);
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setSelectedIds((prev) => prev.filter((sel) => sel !== id));
      setConfirmDeleteId(null);
      router.refresh();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : messages.dashboard.history.deleteFailed,
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      aria-label={messages.dashboard.history.sectionAria}
      className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-xs"
    >
      {/* Header & Controls */}
      <div className="border-b border-[#E2E8F0] px-6 py-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                {messages.dashboard.history.title}
              </h2>
              <span className="inline-flex items-center rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#64748B] ring-1 ring-inset ring-[#E2E8F0]">
                {totalCount}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#64748B]">{messages.dashboard.history.subtitle}</p>
          </div>

          {items.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Search Input */}
              <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                <Search
                  className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  name="q"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={messages.dashboard.history.searchPlaceholder}
                  aria-label={messages.dashboard.history.searchAria}
                  className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] py-2 ps-9 pe-8 text-sm text-[#0F172A] placeholder:text-[#64748B] transition-colors focus:border-[#10B981] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label={messages.dashboard.history.clearSearch}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:text-[#0F172A]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {/* Sort Dropdown */}
              <div className="relative flex items-center">
                <ArrowUpDown
                  className="pointer-events-none absolute start-3 h-3.5 w-3.5 text-[#64748B]"
                  aria-hidden="true"
                />
                <select
                  aria-label={messages.dashboard.history.sortAria}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as AssessmentSort)}
                  className="appearance-none rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] py-2 ps-8 pe-8 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] focus:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
                >
                  <option value="date_desc">{messages.dashboard.history.sortNewest}</option>
                  <option value="date_asc">{messages.dashboard.history.sortOldest}</option>
                  <option value="score_desc">{messages.dashboard.history.sortHighest}</option>
                  <option value="score_asc">{messages.dashboard.history.sortLowest}</option>
                </select>
              </div>

              {/* Compare Selected CTA */}
              {compareSelectedHref ? (
                <div className="flex items-center gap-1.5">
                  <Link
                    href={compareSelectedHref}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 py-2 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-emerald-600"
                  >
                    <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
                    {messages.dashboard.history.compareSelected}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    aria-label={messages.dashboard.history.clearCompareSelection}
                    className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-2 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#64748B]">
                  <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                  {selectedIds.length === 1
                    ? messages.dashboard.history.selectOneMore
                    : messages.dashboard.history.selectTwoToCompare}
                </span>
              )}
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label={messages.common.dismissError}
              className="rounded p-1 text-red-600 hover:bg-red-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Empty State: 0 total assessments */}
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F8FAFC] text-[#0F172A] ring-1 ring-[#E2E8F0]">
            <Camera className="h-6 w-6 text-[#10B981]" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#0F172A]">
            {messages.dashboard.history.emptyTitle}
          </h3>
          <p className="mt-1.5 max-w-md text-sm text-[#64748B]">
            {messages.dashboard.history.emptyBody}
          </p>
          <Link
            href="/assessments/new"
            className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800"
          >
            {messages.common.newAssessmentPlus}
          </Link>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        /* Empty Search State */
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-semibold text-[#0F172A]">
            {interpolate(messages.dashboard.history.noMatchesTitle, { query: query.trim() })}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">{messages.dashboard.history.noMatchesBody}</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            {messages.dashboard.history.clearSearch}
          </button>
        </div>
      ) : (
        /* Assessment Rows */
        <ul className="divide-y divide-[#E2E8F0]">
          {filteredAndSorted.map((item) => {
            const band = getScoreBand(item.overallScore);
            const bandLabel = getLocalizedScoreBandLabel(band, locale);
            const displayLabel = item.label?.trim() || messages.common.untitledAssessment;
            const isSelected = selectedIds.includes(item.id);
            const selectionDisabled = !isSelected && selectedIds.length >= 2;
            const isExporting = Boolean(exportingById[item.id]);
            const isConfirmingDelete = confirmDeleteId === item.id;
            const isDeleting = deletingId === item.id;

            return (
              <li
                key={item.id}
                data-testid="assessment-row"
                className={`flex flex-col gap-4 px-6 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                  isSelected ? 'bg-emerald-50/40' : 'hover:bg-[#F8FAFC]/80'
                }`}
              >
                {/* Left: Checkbox + Thumbnail + Meta */}
                <div className="flex min-w-0 items-center gap-4">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={selectionDisabled}
                    onChange={() => toggleSelection(item.id)}
                    aria-label={interpolate(messages.dashboard.history.selectForComparisonAria, {
                      label: displayLabel,
                    })}
                    title={
                      selectionDisabled
                        ? messages.dashboard.history.selectMaxTooltip
                        : messages.dashboard.history.selectTooltip
                    }
                    className="h-4 w-4 shrink-0 cursor-pointer rounded border-[#CBD5E1] text-[#10B981] focus:ring-[#10B981] disabled:cursor-not-allowed disabled:opacity-40"
                  />

                  <Link
                    href={`/assessments/${item.id}`}
                    className="shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]"
                  >
                    <img
                      src={item.frontThumbnailUrl}
                      alt={interpolate(messages.dashboard.history.thumbnailAlt, {
                        label: displayLabel,
                      })}
                      loading="lazy"
                      className="h-14 w-11 object-cover object-top"
                    />
                  </Link>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/assessments/${item.id}`}
                        className="truncate text-sm font-semibold text-[#0F172A] hover:text-[#10B981]"
                      >
                        {displayLabel}
                      </Link>
                      <span className="text-xs text-[#64748B]">
                        {formatLocalizedDate(item.takenAt, locale)}
                      </span>
                    </div>

                    {item.notes ? (
                      <p className="mt-0.5 line-clamp-1 text-xs text-[#64748B]">{item.notes}</p>
                    ) : null}

                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span
                        title={bandLabel}
                        dir="ltr"
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ring-1 ring-inset ${SCORE_PILL_STYLES[band]}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${SCORE_DOT_STYLES[band]}`}
                        />
                        {item.overallScore.toFixed(1)}%
                      </span>
                      <span className="inline-flex items-center rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[#475569] ring-1 ring-inset ring-[#E2E8F0]">
                        {item.deviationsCount}{' '}
                        {item.deviationsCount === 1
                          ? messages.common.deviationSingular
                          : messages.common.deviationPlural}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Row Actions */}
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {isConfirmingDelete ? (
                    <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5">
                      <span className="text-xs font-medium text-red-800">
                        {messages.dashboard.history.deleteScanPrompt}
                      </span>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => handleConfirmDelete(item.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {isDeleting ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : null}
                        {isDeleting ? messages.common.deleting : messages.common.confirm}
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {messages.common.cancel}
                      </button>
                    </div>
                  ) : (
                    <>
                      <Link
                        href={`/assessments/${item.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                      >
                        <Eye className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                        {messages.common.view}
                      </Link>

                      <Link
                        href={`/compare?b=${encodeURIComponent(item.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                      >
                        <GitCompareArrows
                          className="h-3.5 w-3.5 text-[#64748B]"
                          aria-hidden="true"
                        />
                        {messages.common.compare}
                      </Link>

                      <button
                        type="button"
                        onClick={() => handleExportPdf(item.id)}
                        disabled={isExporting}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isExporting ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin text-[#64748B]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                        )}
                        {isExporting ? messages.common.exporting : messages.common.pdf}
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={interpolate(messages.dashboard.history.deleteAria, {
                          label: displayLabel,
                        })}
                        className="inline-flex items-center gap-1 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {messages.common.delete}
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
