'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  GitCompareArrows,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { LandmarkEditor } from '@/components/posture/LandmarkEditor';
import type { AssessmentDetail } from '@/lib/api/assessment-schemas';
import { analyzePosture } from '@/lib/posture/analyze';
import { NON_DIAGNOSTIC_DISCLAIMER } from '@/lib/posture/educational-copy';
import { getScoreBand } from '@/lib/posture/thresholds';
import {
  VIEW_TYPES,
  type LandmarkIndex,
  type ManualOverride,
  type OverlayPrimitive,
  type ViewPoseRecord,
  type ViewType,
} from '@/lib/posture/types';
import {
  DeviationCard,
  formatSignedDeg,
  SEVERITY_BADGE_CLASSES,
  SEVERITY_LABELS,
  VIEW_DISPLAY_LABELS,
} from './DeviationCard';

export interface AssessmentReportClientProps {
  initialAssessment: AssessmentDetail;
}

const SCORE_BAND_COLOR: Record<'green' | 'amber' | 'red', string> = {
  green: '#16A34A',
  amber: '#D98A16',
  red: '#DC2626',
};

const SCORE_BAND_PILL: Record<'green' | 'amber' | 'red', string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  red: 'bg-red-50 text-red-800 ring-red-200',
};

const SHORT_VIEW_LABELS: Record<ViewType, string> = {
  front: 'Front',
  left_side: 'Left Side',
  right_side: 'Right Side',
  back: 'Back',
};

function formatAssessmentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function buildOverridesMap(
  assessment: AssessmentDetail,
): Record<ViewType, Partial<Record<LandmarkIndex, ManualOverride>>> {
  return {
    front: { ...(assessment.views.front.manualOverrides ?? {}) },
    left_side: { ...(assessment.views.left_side.manualOverrides ?? {}) },
    right_side: { ...(assessment.views.right_side.manualOverrides ?? {}) },
    back: { ...(assessment.views.back.manualOverrides ?? {}) },
  };
}

export function AssessmentReportClient({
  initialAssessment,
}: AssessmentReportClientProps) {
  const router = useRouter();
  const [assessment, setAssessment] = useState<AssessmentDetail>(initialAssessment);
  const [showEducationalCopy, setShowEducationalCopy] = useState(true);

  // Inline metadata editing state
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [labelDraft, setLabelDraft] = useState(initialAssessment.label ?? '');
  const [notesDraft, setNotesDraft] = useState(initialAssessment.notes ?? '');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Inline landmark editor drawer state
  const [isEditingLandmarks, setIsEditingLandmarks] = useState(false);
  const [activeEditView, setActiveEditView] = useState<ViewType>('front');
  const [draftOverrides, setDraftOverrides] = useState<
    Record<ViewType, Partial<Record<LandmarkIndex, ManualOverride>>>
  >(() => buildOverridesMap(initialAssessment));
  const [touchedViews, setTouchedViews] = useState<ViewType[]>([]);
  const [savingLandmarks, setSavingLandmarks] = useState(false);
  const [resettingView, setResettingView] = useState(false);
  const [landmarkError, setLandmarkError] = useState<string | null>(null);

  // Accordion, PDF export, delete & status toast state
  const [normalAccordionOpen, setNormalAccordionOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const orderedDeviations = useMemo(
    () => [...assessment.deviations].sort((a, b) => a.orderIndex - b.orderIndex),
    [assessment.deviations],
  );
  const detectedDeviations = useMemo(
    () => orderedDeviations.filter((d) => d.detected),
    [orderedDeviations],
  );
  const normalDeviations = useMemo(
    () => orderedDeviations.filter((d) => !d.detected),
    [orderedDeviations],
  );

  // Live synchronous biomechanical preview while landmark editor is open
  const liveAnalysis = useMemo(() => {
    if (!isEditingLandmarks) return null;
    const poseViews = {} as Record<ViewType, ViewPoseRecord>;
    for (const vt of VIEW_TYPES) {
      const v = assessment.views[vt];
      poseViews[vt] = {
        view: vt,
        imageWidth: v.imageWidth,
        imageHeight: v.imageHeight,
        flippedHorizontal: v.flippedHorizontal,
        autoLandmarks: v.autoLandmarks,
        worldLandmarks: v.worldLandmarks,
        manualOverrides: draftOverrides[vt],
        faceBlurBox: v.faceBlurBox ?? null,
      };
    }
    return analyzePosture(poseViews);
  }, [isEditingLandmarks, assessment.views, draftOverrides]);

  const liveOverlaysForActiveView = useMemo<OverlayPrimitive[]>(() => {
    if (!liveAnalysis) return [];
    return liveAnalysis.deviations
      .filter((d) => d.primaryView === activeEditView && d.detected)
      .flatMap((d) => d.overlays);
  }, [liveAnalysis, activeEditView]);

  const liveActiveViewDeviations = useMemo(() => {
    if (!liveAnalysis) return [];
    return liveAnalysis.deviations.filter((d) => d.primaryView === activeEditView);
  }, [liveAnalysis, activeEditView]);

  const advisories = useMemo(() => {
    const list: string[] = [];
    if (
      assessment.estimatedCameraRollDeg !== null &&
      !assessment.globalWarnings.some((w) => w.toLowerCase().includes('camera appears tilted'))
    ) {
      list.push(
        `Estimated camera roll: ${formatSignedDeg(assessment.estimatedCameraRollDeg)} (front/back tilt auto-compensated).`,
      );
    }
    for (const w of assessment.globalWarnings) {
      if (w && !list.includes(w)) {
        list.push(w);
      }
    }
    for (const vt of VIEW_TYPES) {
      for (const w of assessment.views[vt].validationWarnings ?? []) {
        const prefixed = `${SHORT_VIEW_LABELS[vt]}: ${w}`;
        if (!list.includes(prefixed)) {
          list.push(prefixed);
        }
      }
    }
    return list;
  }, [assessment]);

  const scoreBand = getScoreBand(assessment.overallScore);
  const scoreColor = SCORE_BAND_COLOR[scoreBand];

  function openLandmarkEditor() {
    setDraftOverrides(buildOverridesMap(assessment));
    setTouchedViews([]);
    setLandmarkError(null);
    setStatusMessage(null);
    setIsEditingLandmarks(true);
  }

  function closeLandmarkEditor() {
    setIsEditingLandmarks(false);
    setLandmarkError(null);
  }

  function handleDraftOverrideChange(
    view: ViewType,
    nextOverrides: Partial<Record<LandmarkIndex, ManualOverride>>,
  ) {
    setDraftOverrides((prev) => ({
      ...prev,
      [view]: nextOverrides,
    }));
    setTouchedViews((prev) => (prev.includes(view) ? prev : [...prev, view]));
  }

  function handleClearDraftView(view: ViewType) {
    setDraftOverrides((prev) => ({
      ...prev,
      [view]: {},
    }));
    setTouchedViews((prev) => (prev.includes(view) ? prev : [...prev, view]));
  }

  async function handleSaveLandmarks() {
    if (savingLandmarks) return;
    setSavingLandmarks(true);
    setLandmarkError(null);
    setStatusMessage(null);

    const viewsToSend: ViewType[] =
      touchedViews.length > 0 ? touchedViews : [activeEditView];
    const manualOverridesByView: Partial<
      Record<ViewType, Partial<Record<LandmarkIndex, ManualOverride>>>
    > = {};
    for (const vt of viewsToSend) {
      manualOverridesByView[vt] = draftOverrides[vt] ?? {};
    }

    try {
      const res = await fetch(`/api/assessments/${assessment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manualOverridesByView }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || 'Failed to save landmark adjustments');
      }
      const updated = (await res.json()) as AssessmentDetail;
      setAssessment(updated);
      setDraftOverrides(buildOverridesMap(updated));
      setTouchedViews([]);
      setIsEditingLandmarks(false);
      setStatusMessage('Landmarks updated and posture metrics recalculated.');
    } catch (err) {
      setLandmarkError(
        err instanceof Error ? err.message : 'Failed to save landmark adjustments',
      );
    } finally {
      setSavingLandmarks(false);
    }
  }

  async function handleResetViewOnServer() {
    if (resettingView || savingLandmarks) return;
    setResettingView(true);
    setLandmarkError(null);
    setStatusMessage(null);

    try {
      const res = await fetch(`/api/assessments/${assessment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manualOverridesByView: {
            [activeEditView]: {},
          },
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || 'Failed to reset view landmarks');
      }
      const updated = (await res.json()) as AssessmentDetail;
      setAssessment(updated);
      setDraftOverrides((prev) => ({
        ...prev,
        [activeEditView]: {},
      }));
      setTouchedViews((prev) => prev.filter((v) => v !== activeEditView));
      setStatusMessage(`${VIEW_DISPLAY_LABELS[activeEditView]} reset to automatic landmarks.`);
    } catch (err) {
      setLandmarkError(
        err instanceof Error ? err.message : 'Failed to reset view landmarks',
      );
    } finally {
      setResettingView(false);
    }
  }

  async function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    if (savingMeta) return;
    setSavingMeta(true);
    setMetaError(null);
    setStatusMessage(null);

    try {
      const trimmedLabel = labelDraft.trim();
      const res = await fetch(`/api/assessments/${assessment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: trimmedLabel.length > 0 ? trimmedLabel : null,
          notes: notesDraft.length > 0 ? notesDraft : null,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || 'Failed to update assessment details');
      }
      const updated = (await res.json()) as AssessmentDetail;
      setAssessment(updated);
      setLabelDraft(updated.label ?? '');
      setNotesDraft(updated.notes ?? '');
      setIsEditingMeta(false);
      setStatusMessage('Assessment label and notes saved.');
    } catch (err) {
      setMetaError(
        err instanceof Error ? err.message : 'Failed to update assessment details',
      );
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return;
    setExportingPdf(true);
    setPdfError(null);

    try {
      const { exportAssessmentPdf } = await import('@/lib/pdf/export-pdf');
      await exportAssessmentPdf(assessment, { showEducationalCopy });
    } catch (err) {
      setPdfError(
        err instanceof Error ? err.message : 'Failed to generate PDF report',
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const res = await fetch(`/api/assessments/${assessment.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.error || 'Failed to delete assessment');
      }
      router.push('/');
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete assessment');
      setDeleting(false);
    }
  }

  const deviationsCountText = `${assessment.deviationsCount} ${
    assessment.deviationsCount === 1 ? 'deviation' : 'deviations'
  } found`;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Top breadcrumb & status banner */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#64748B] transition-colors hover:text-[#0F172A]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Dashboard
        </Link>
        {statusMessage ? (
          <div
            role="status"
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              aria-label="Dismiss notification"
              className="ml-1 text-emerald-600 hover:text-emerald-900"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* Cover Summary Card */}
      <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs">
        <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-12 lg:p-8">
          {/* Left: Score, Metadata, Actions */}
          <div className="flex flex-col justify-between space-y-6 lg:col-span-6">
            <div className="space-y-4">
              {/* Label, date & privacy badge */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] px-2.5 py-1 font-medium text-[#0F172A] ring-1 ring-inset ring-[#E2E8F0]">
                  <Calendar className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                  {formatAssessmentDate(assessment.takenAt)}
                </span>
                {assessment.faceBlurApplied ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Face blurred locally
                  </span>
                ) : null}
              </div>

              {/* Score Hero */}
              <div className="space-y-1.5">
                <p className="text-sm font-medium uppercase tracking-wider text-[#64748B]">
                  Your posture score is
                </p>
                <div className="flex flex-wrap items-baseline gap-4">
                  <span
                    data-testid="overall-score-value"
                    className="text-5xl font-bold tracking-tight sm:text-6xl"
                    style={{ color: scoreColor }}
                  >
                    {assessment.overallScore.toFixed(1)}%
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ring-1 ring-inset ${SCORE_BAND_PILL[scoreBand]}`}
                  >
                    {deviationsCountText}
                  </span>
                </div>
              </div>

              {/* Editable Label & Notes */}
              {!isEditingMeta ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h1 className="text-base font-semibold text-[#0F172A]">
                        {assessment.label || 'Untitled Assessment'}
                      </h1>
                      <p className="whitespace-pre-wrap text-sm text-[#475569]">
                        {assessment.notes || 'No notes recorded for this assessment.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLabelDraft(assessment.label ?? '');
                        setNotesDraft(assessment.notes ?? '');
                        setMetaError(null);
                        setIsEditingMeta(true);
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                      Edit Details
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveMetadata}
                  className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4"
                >
                  <div>
                    <label
                      htmlFor="assessment-label-input"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Assessment Label
                    </label>
                    <input
                      id="assessment-label-input"
                      type="text"
                      maxLength={120}
                      value={labelDraft}
                      onChange={(e) => setLabelDraft(e.target.value)}
                      placeholder="e.g., Baseline, Week 4 Check-in"
                      className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="assessment-notes-input"
                      className="block text-xs font-semibold text-[#0F172A]"
                    >
                      Notes
                    </label>
                    <textarea
                      id="assessment-notes-input"
                      rows={3}
                      maxLength={2000}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Optional context (footwear, lighting, training cycle...)"
                      className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981]/20"
                    />
                  </div>
                  {metaError ? (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {metaError}
                    </p>
                  ) : null}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingMeta(false)}
                      disabled={savingMeta}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingMeta}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      {savingMeta ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Save Details
                    </button>
                  </div>
                </form>
              )}

              {/* Camera-roll & global advisories banner */}
              {advisories.length > 0 ? (
                <div
                  data-testid="advisories-banner"
                  className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-950"
                >
                  <div className="flex items-center gap-2 font-semibold text-amber-900">
                    <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <span>Measurement Advisories</span>
                  </div>
                  <ul className="space-y-1 pl-6 text-amber-900">
                    {advisories.map((msg, idx) => (
                      <li key={idx} className="list-disc">
                        {msg}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {/* Action Bar & Educational Notes Toggle */}
            <div className="space-y-3 border-t border-[#E2E8F0] pt-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    isEditingLandmarks ? closeLandmarkEditor() : openLandmarkEditor()
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                    isEditingLandmarks
                      ? 'bg-[#10B981] text-white hover:bg-emerald-600'
                      : 'bg-[#0F172A] text-white hover:bg-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  Edit Landmarks
                </button>

                <Link
                  href={`/compare?b=${assessment.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
                >
                  <GitCompareArrows className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                  Compare
                </Link>

                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={exportingPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exportingPdf ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#64748B]" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                  )}
                  {exportingPdf ? 'Exporting PDF...' : 'Export PDF'}
                </button>

                {!confirmingDelete ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmingDelete(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 transition-colors hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5">
                    <span className="text-xs font-medium text-red-800">Delete permanently?</span>
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={deleting}
                      className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {deleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(false)}
                      disabled={deleting}
                      className="rounded-md border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {/* Educational Notes toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm font-medium text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={showEducationalCopy}
                    onChange={(e) => setShowEducationalCopy(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#10B981] focus:ring-2 focus:ring-[#10B981]"
                  />
                  <span>Educational Notes</span>
                  <span className="sr-only">Hide educational guidance</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      showEducationalCopy
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                        : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {showEducationalCopy ? 'Shown' : 'Hidden'}
                  </span>
                </label>
                <span className="text-xs text-[#64748B]">
                  Also applies to exported PDF reports
                </span>
              </div>

              {pdfError ? (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {pdfError}
                </p>
              ) : null}
              {deleteError ? (
                <p role="alert" className="text-xs font-medium text-red-600">
                  {deleteError}
                </p>
              ) : null}
            </div>
          </div>

          {/* Right: 2x2 Photo Overview Grid (plain <img>, NEVER next/image) */}
          <div className="lg:col-span-6">
            <div
              data-testid="photo-overview-grid"
              className="grid grid-cols-2 gap-3 sm:gap-4"
            >
              {VIEW_TYPES.map((vt) => {
                const viewDto = assessment.views[vt];
                const adjustedCount = Object.keys(viewDto.manualOverrides ?? {}).length;
                return (
                  <figure
                    key={vt}
                    className="group relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]"
                  >
                    <div className="aspect-[3/4] w-full overflow-hidden bg-slate-100">
                      {/* Plain <img> intentionally used to consume 0 Vercel Image Optimization quota */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={viewDto.photoUrl}
                        alt={`${VIEW_DISPLAY_LABELS[vt]} standing posture photo`}
                        width={viewDto.imageWidth}
                        height={viewDto.imageHeight}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <figcaption className="flex items-center justify-between border-t border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs">
                      <span className="font-semibold text-[#0F172A]">
                        {SHORT_VIEW_LABELS[vt]}
                      </span>
                      {adjustedCount > 0 ? (
                        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          {adjustedCount} edited
                        </span>
                      ) : null}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Inline Edit Landmarks Drawer / Mode */}
      {isEditingLandmarks && liveAnalysis ? (
        <section
          data-testid="landmark-editor-drawer"
          aria-label="Edit Landmarks"
          className="overflow-hidden rounded-2xl border-2 border-[#10B981]/50 bg-white shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-emerald-50/50 px-5 py-4 sm:px-6">
            <div className="flex items-center gap-2.5">
              <Edit3 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">
                  Edit Anatomical Landmarks
                </h2>
                <p className="text-xs text-[#64748B]">
                  Adjust joint dots to preview updated posture metrics immediately. Saving updates coordinates without re-uploading photos.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={closeLandmarkEditor}
              aria-label="Close landmark editor"
              className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#64748B] hover:bg-slate-50 hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 p-5 lg:grid-cols-12 sm:p-6">
            {/* Left: View tabs + LandmarkEditor */}
            <div className="space-y-4 lg:col-span-7">
              <div
                role="tablist"
                aria-label="Assessment views"
                className="flex flex-wrap gap-2"
              >
                {VIEW_TYPES.map((vt) => {
                  const isActive = vt === activeEditView;
                  const ovCount = Object.keys(draftOverrides[vt] ?? {}).length;
                  return (
                    <button
                      key={vt}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveEditView(vt)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#0F172A] text-white'
                          : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-slate-100'
                      }`}
                    >
                      <span>{SHORT_VIEW_LABELS[vt]}</span>
                      {ovCount > 0 ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                            isActive
                              ? 'bg-emerald-500/25 text-emerald-200'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {ovCount}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <LandmarkEditor
                view={activeEditView}
                src={assessment.views[activeEditView].photoUrl}
                imageWidth={assessment.views[activeEditView].imageWidth}
                imageHeight={assessment.views[activeEditView].imageHeight}
                autoLandmarks={assessment.views[activeEditView].autoLandmarks}
                manualOverrides={draftOverrides[activeEditView]}
                overlays={liveOverlaysForActiveView}
                onChange={(next) => handleDraftOverrideChange(activeEditView, next)}
                onResetView={() => handleClearDraftView(activeEditView)}
              />
            </div>

            {/* Right: Live Recalculation Preview & Save/Reset Controls */}
            <div className="flex flex-col justify-between space-y-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                    Live Recalculation Preview
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    Instant
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Preview Score</p>
                    <p
                      data-testid="live-preview-score"
                      className="mt-1 text-2xl font-bold"
                      style={{ color: SCORE_BAND_COLOR[getScoreBand(liveAnalysis.score)] }}
                    >
                      {liveAnalysis.score.toFixed(1)}%
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      Saved: {assessment.overallScore.toFixed(1)}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                    <p className="text-[11px] font-medium text-[#64748B]">Deviations</p>
                    <p className="mt-1 text-2xl font-bold text-[#0F172A]">
                      {liveAnalysis.deviationsCount}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      Saved: {assessment.deviationsCount}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    Checks on {VIEW_DISPLAY_LABELS[activeEditView]}
                  </h3>
                  <div className="space-y-1.5">
                    {liveActiveViewDeviations.map((dev) => (
                      <div
                        key={dev.id}
                        className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[#0F172A]">{dev.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ring-inset ${SEVERITY_BADGE_CLASSES[dev.severity]}`}
                        >
                          {SEVERITY_LABELS[dev.severity]} · {formatSignedDeg(dev.metricDeg)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#E2E8F0] pt-4">
                {landmarkError ? (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {landmarkError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleResetViewOnServer}
                    disabled={resettingView || savingLandmarks}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-slate-50 disabled:opacity-60"
                  >
                    {resettingView ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Reset View
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeLandmarkEditor}
                      disabled={savingLandmarks || resettingView}
                      className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#475569] hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveLandmarks}
                      disabled={savingLandmarks || resettingView}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                    >
                      {savingLandmarks ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {savingLandmarks ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Numbered 1..N Horizontal TOC Pill Bar */}
      {detectedDeviations.length > 0 ? (
        <nav
          aria-label="Detected deviations contents"
          data-testid="deviations-toc"
          className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Detected Deviations ({detectedDeviations.length})
            </h2>
            <span className="text-xs text-[#64748B]">Jump to section</span>
          </div>
          <ol className="flex flex-wrap gap-2">
            {detectedDeviations.map((dev, idx) => {
              const displayIndex = idx + 1;
              return (
                <li key={dev.id}>
                  <a
                    href={`#deviation-${dev.id}`}
                    className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:border-[#0F172A]/30 hover:bg-slate-100"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0F172A] text-[11px] font-semibold text-white">
                      {displayIndex}
                    </span>
                    <span>{dev.title}</span>
                    <span className="font-mono text-[11px] text-[#64748B]">
                      {formatSignedDeg(dev.metricDeg)}
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>
      ) : (
        <section className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-emerald-900">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-[#16A34A]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold">No significant deviations detected</h2>
            <p className="text-sm text-emerald-800">
              All 10 standing posture checks measured within normal alignment ranges.
            </p>
          </div>
        </section>
      )}

      {/* Detected Deviation Cards (1..N) */}
      {detectedDeviations.length > 0 ? (
        <section aria-label="Postural deviation details" className="space-y-6">
          {detectedDeviations.map((dev, idx) => (
            <DeviationCard
              key={dev.id}
              index={idx + 1}
              deviation={dev}
              view={assessment.views[dev.primaryView]}
              showEducationalCopy={showEducationalCopy}
            />
          ))}
        </section>
      ) : null}

      {/* Collapsible "Within normal range (M)" Accordion */}
      {normalDeviations.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs">
          <button
            type="button"
            aria-expanded={normalAccordionOpen}
            onClick={() => setNormalAccordionOpen((prev) => !prev)}
            className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[#F8FAFC] sm:px-6"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-[#16A34A]" aria-hidden="true" />
              <span className="text-sm font-semibold text-[#0F172A]">
                Within normal range ({normalDeviations.length})
              </span>
            </div>
            {normalAccordionOpen ? (
              <ChevronDown className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
            )}
          </button>

          {normalAccordionOpen ? (
            <div
              data-testid="within-normal-list"
              className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]"
            >
              {normalDeviations.map((dev) => (
                <div
                  key={dev.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#0F172A]">
                        {dev.title}
                      </span>
                      <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] text-[#64748B]">
                        {VIEW_DISPLAY_LABELS[dev.primaryView]}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B]">{dev.findingText}</p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    <span>Normal</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatSignedDeg(dev.metricDeg)}</span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Verbatim Non-Diagnostic Disclaimer Footer */}
      <footer className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-4 text-center text-xs text-[#64748B]">
        <p>{NON_DIAGNOSTIC_DISCLAIMER}</p>
      </footer>
    </main>
  );
}
