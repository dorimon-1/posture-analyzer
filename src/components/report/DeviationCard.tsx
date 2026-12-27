import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { AnnotatedPhoto } from '@/components/posture/AnnotatedPhoto';
import { IdealPostureSvg } from '@/components/posture/IdealPostureSvg';
import type { AssessmentViewDto } from '@/lib/api/assessment-schemas';
import { getEducationalCopy } from '@/lib/posture/educational-copy';
import type { DeviationResult, Severity, ViewType } from '@/lib/posture/types';

export interface DeviationCardProps {
  index: number;
  deviation: DeviationResult;
  view: AssessmentViewDto;
  showEducationalCopy: boolean;
}

export const VIEW_DISPLAY_LABELS: Record<ViewType, string> = {
  front: 'Front View',
  left_side: 'Left Side View',
  right_side: 'Right Side View',
  back: 'Back View',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  normal: 'Normal',
  mild: 'Mild',
  moderate: 'Moderate',
  severe: 'Severe',
};

export const SEVERITY_BADGE_CLASSES: Record<Severity, string> = {
  normal: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  mild: 'bg-amber-50 text-amber-800 ring-amber-200',
  moderate: 'bg-orange-50 text-orange-800 ring-orange-200',
  severe: 'bg-red-50 text-red-700 ring-red-200',
};

export function formatSignedDeg(deg: number): string {
  const safe = Number.isFinite(deg) ? deg : 0;
  const rounded = Math.round(safe * 10) / 10;
  if (Math.abs(rounded) < 0.05) {
    return '0.0°';
  }
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}°`;
}

function formatSecondaryMetrics(
  metrics: Record<string, number> | null,
): string | null {
  if (!metrics) return null;
  const entries = Object.entries(metrics).filter(([, val]) => Number.isFinite(val));
  if (entries.length === 0) return null;
  if ('varusL' in metrics && 'varusR' in metrics) {
    return `Left knee: ${formatSignedDeg(metrics.varusL)} · Right knee: ${formatSignedDeg(metrics.varusR)}`;
  }
  if ('ankleStaggerPct' in metrics) {
    return `Ankle stagger: ${metrics.ankleStaggerPct.toFixed(1)}% of leg length`;
  }
  return entries
    .map(([key, val]) => `${key}: ${val.toFixed(1)}`)
    .join(' · ');
}

export function DeviationCard({
  index,
  deviation,
  view,
  showEducationalCopy,
}: DeviationCardProps) {
  const educational = getEducationalCopy(deviation.id, deviation.direction);
  const secondarySummary = formatSecondaryMetrics(deviation.secondaryMetrics);
  const severityLabel = SEVERITY_LABELS[deviation.severity];
  const severityClass = SEVERITY_BADGE_CLASSES[deviation.severity];
  const signedMetric = formatSignedDeg(deviation.metricDeg);

  return (
    <article
      id={`deviation-${deviation.id}`}
      data-testid={`deviation-card-${deviation.id}`}
      className="scroll-mt-24 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC]/70 px-5 py-4 sm:px-6">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              {index}. {deviation.title}
            </h2>
            <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-white px-2 py-0.5 text-[11px] font-medium text-[#64748B]">
              {VIEW_DISPLAY_LABELS[deviation.primaryView]}
            </span>
            {deviation.usedManualOverrides ? (
              <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                Manually adjusted
              </span>
            ) : null}
          </div>
          {secondarySummary ? (
            <p className="text-xs text-[#64748B]">{secondarySummary}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            data-testid={`severity-badge-${deviation.id}`}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${severityClass}`}
          >
            <span>{severityLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{signedMetric}</span>
          </span>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-5 p-5 sm:p-6">
        {/* Directional finding sentence */}
        <div className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm leading-relaxed text-[#0F172A]">
          {deviation.detected ? (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
          )}
          <p className="font-medium">{deviation.findingText}</p>
        </div>

        {/* Per-deviation measurement warnings */}
        {deviation.warnings.length > 0 ? (
          <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            {deviation.warnings.map((warning, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                <span>{warning}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* 2-Column Visual Comparison: Ideal Reference vs Annotated User Photo */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              <span>Ideal Alignment</span>
              <span className="inline-flex items-center gap-1.5 font-normal normal-case text-[#10B981]">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Reference plumb &amp; level
              </span>
            </div>
            <IdealPostureSvg
              deviationId={deviation.id}
              primaryView={deviation.primaryView}
              className="h-[340px] w-full sm:h-[380px]"
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              <span>Your Posture ({VIEW_DISPLAY_LABELS[deviation.primaryView]})</span>
              <span className="inline-flex items-center gap-1.5 font-normal normal-case text-[#64748B]">
                <span className="h-2 w-2 rounded-full bg-[#EF4444]" aria-hidden="true" />
                Measured overlay
              </span>
            </div>
            <div className="flex h-[340px] items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-2 sm:h-[380px]">
              <AnnotatedPhoto
                src={view.photoUrl}
                alt={`${deviation.title} — ${VIEW_DISPLAY_LABELS[deviation.primaryView]} annotated posture photo`}
                imageWidth={view.imageWidth}
                imageHeight={view.imageHeight}
                overlays={deviation.overlays}
                className="max-h-full max-w-full"
              />
            </div>
          </div>
        </div>

        {/* 2-Column Static Educational Notes */}
        {showEducationalCopy ? (
          <div
            data-testid={`educational-notes-${deviation.id}`}
            className="grid grid-cols-1 gap-5 border-t border-[#E2E8F0] pt-5 md:grid-cols-2"
          >
            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                How does it affect you?
              </h3>
              <ul className="space-y-2 text-sm leading-relaxed text-[#475569]">
                {educational.effects.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-2.5">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Why did it happen?
              </h3>
              <ul className="space-y-2 text-sm leading-relaxed text-[#475569]">
                {educational.causes.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#64748B]"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ) : null}
      </div>
    </article>
  );
}
