'use client';

import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FlipHorizontal2,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { getLocalizedViewLabel, interpolate } from '../../lib/i18n/locales';
import type {
  BlurBox,
  LandmarkIndex,
  ManualOverride,
  NormalizedPoint,
  ViewType,
  ViewValidationResult,
  WorldPoint,
} from '../../lib/posture/types';

export const VIEW_LABELS: Record<ViewType, string> = {
  front: 'Front',
  left_side: 'Left Side',
  right_side: 'Right Side',
  back: 'Back',
};

export const VIEW_HINTS: Record<ViewType, string> = {
  front: 'Face the camera squarely, arms relaxed at your sides.',
  left_side: 'Turn 90° so your left side faces the camera.',
  right_side: 'Turn 90° so your right side faces the camera.',
  back: 'Face directly away from the camera, head neutral.',
};

export interface PhotoSlotState {
  view: ViewType;
  status: 'empty' | 'detecting' | 'ready' | 'error';
  file: File | null;
  unblurredCanvas: HTMLCanvasElement | null;
  previewUrl: string | null;
  width: number;
  height: number;
  flippedHorizontal: boolean;
  poseCount: number;
  autoLandmarks: NormalizedPoint[];
  worldLandmarks: WorldPoint[];
  manualOverrides: Partial<Record<LandmarkIndex, ManualOverride>>;
  validation: ViewValidationResult | null;
  faceBlurBox: BlurBox | null;
  delegateUsed: 'GPU' | 'CPU' | null;
  modelVariantUsed: 'heavy' | 'full' | 'custom' | null;
  processingError: string | null;
  revision: number;
}

export interface PhotoSlotCardProps {
  slot: PhotoSlotState;
  faceBlurApplied: boolean;
  onFileSelected: (view: ViewType, file: File) => void;
  onToggleFlip: (view: ViewType) => void;
  onSwapWith: (fromView: ViewType, toView: ViewType) => void;
  onClear: (view: ViewType) => void;
}

function StatusPill({ slot }: { slot: PhotoSlotState }) {
  const { messages } = useI18n();
  const t = messages.wizard.slot;

  if (slot.status === 'detecting') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-200">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        {t.detecting}
      </span>
    );
  }

  if (slot.status === 'error' || (slot.validation && !slot.validation.valid)) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
        <AlertCircle className="h-3 w-3" aria-hidden="true" />
        {t.needsAttention}
      </span>
    );
  }

  if (slot.validation?.valid && slot.validation.warnings.length > 0) {
    const count = slot.validation.warnings.length;
    const noteText =
      count === 1
        ? interpolate(t.validWithNote, { count })
        : interpolate(t.validWithNotes, { count });
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        {noteText}
      </span>
    );
  }

  if (slot.validation?.valid) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
        <CheckCircle2 className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
        {t.valid}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-[#64748B]">
      {t.awaitingPhoto}
    </span>
  );
}

export function PhotoSlotCard({
  slot,
  faceBlurApplied,
  onFileSelected,
  onToggleFlip,
  onSwapWith,
  onClear,
}: PhotoSlotCardProps) {
  const { locale, dir, messages } = useI18n();
  const t = messages.wizard.slot;

  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const viewLabel = getLocalizedViewLabel(slot.view, locale);
  const hasPhoto = slot.file !== null || slot.previewUrl !== null;
  const suggestedSwap = slot.validation?.suggestedSwapView ?? null;
  const suggestedSwapLabel = suggestedSwap ? getLocalizedViewLabel(suggestedSwap, locale) : '';
  const isBlocked = slot.status === 'error' || (slot.validation !== null && !slot.validation.valid);
  const isValid = slot.validation?.valid === true;

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (picked) {
      onFileSelected(slot.view, picked);
    }
    e.target.value = '';
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragOver(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      onFileSelected(slot.view, dropped);
    }
  }

  const cardBorderClass = isDragOver
    ? 'border-[#10B981] ring-2 ring-[#10B981]/20'
    : isBlocked
      ? 'border-rose-300'
      : isValid
        ? 'border-emerald-300'
        : 'border-[#E2E8F0]';

  return (
    <div
      data-testid={`photo-slot-${slot.view}`}
      className={`flex flex-col rounded-2xl border bg-[#FFFFFF] p-4 shadow-xs transition-colors ${cardBorderClass}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">{viewLabel}</h3>
          <p className="text-[11px] text-[#64748B]">{t.viewHints[slot.view]}</p>
        </div>
        <StatusPill slot={slot} />
      </div>

      {/* Visually-hidden file input linked to explicit accessible label */}
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/*"
        aria-label={interpolate(t.photoAria, { view: viewLabel })}
        onChange={handleInputChange}
        className="sr-only"
      />

      {/* Preview / Dropzone — explicitly dir="ltr" so face-blur box percentages match raw image coordinates in RTL mode */}
      <div
        dir="ltr"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className="relative mt-3 flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC]"
      >
        {slot.previewUrl ? (
          <>
            {/* Plain img used intentionally to avoid Next Image quota */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={slot.previewUrl}
              alt={interpolate(t.previewAlt, { view: viewLabel })}
              className="h-full w-full object-contain"
            />

            {/* Client-side face blur preview mask (actual pixel blur baked on Save via renderBlurredJpeg) */}
            {faceBlurApplied && slot.faceBlurBox ? (
              <div
                data-testid={`face-blur-preview-${slot.view}`}
                aria-label={interpolate(t.faceBlurPreviewAria, { view: viewLabel })}
                style={{
                  left: `${slot.faceBlurBox.x * 100}%`,
                  top: `${slot.faceBlurBox.y * 100}%`,
                  width: `${slot.faceBlurBox.w * 100}%`,
                  height: `${slot.faceBlurBox.h * 100}%`,
                }}
                className="pointer-events-none absolute flex items-center justify-center rounded-md border border-white/60 bg-slate-900/45 backdrop-blur-md"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-white/90" aria-hidden="true" />
              </div>
            ) : null}

            {/* Top-left metadata pill */}
            <div
              dir={dir}
              className="pointer-events-none absolute left-2 top-2 flex flex-wrap items-center gap-1"
            >
              {slot.flippedHorizontal ? (
                <span className="rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  {t.mirroredBadge}
                </span>
              ) : null}
              {faceBlurApplied && slot.faceBlurBox ? (
                <span className="rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  {t.faceBlurredBadge}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <label
            dir={dir}
            htmlFor={inputId}
            className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 px-4 text-center transition-colors hover:bg-slate-100/70"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-2xs">
              <Upload className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-[#0F172A]">
              {interpolate(t.uploadViewPhoto, { view: viewLabel })}
            </span>
            <span className="text-[11px] text-[#64748B]">{t.dragDropHint}</span>
          </label>
        )}

        {slot.status === 'detecting' ? (
          <div
            dir={dir}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 backdrop-blur-xs"
          >
            <Loader2 className="h-6 w-6 animate-spin text-[#0F172A]" aria-hidden="true" />
            <span className="text-xs font-medium text-[#0F172A]">{t.detectingOverlay}</span>
          </div>
        ) : null}
      </div>

      {/* Controls row */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!hasPhoto || slot.status === 'detecting'}
            aria-pressed={slot.flippedHorizontal}
            onClick={() => onToggleFlip(slot.view)}
            className={
              slot.flippedHorizontal
                ? 'inline-flex items-center gap-1 rounded-lg border border-[#0F172A] bg-[#0F172A] px-2.5 py-1.5 text-[11px] font-semibold text-[#FFFFFF] transition-colors disabled:cursor-not-allowed disabled:opacity-40'
                : 'inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40'
            }
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t.mirrorFlip}
          </button>

          {hasPhoto ? (
            <button
              type="button"
              disabled={slot.status === 'detecting'}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              {t.replace}
            </button>
          ) : null}
        </div>

        {hasPhoto ? (
          <button
            type="button"
            disabled={slot.status === 'detecting'}
            onClick={() => onClear(slot.view)}
            aria-label={interpolate(t.removeAria, { view: viewLabel })}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#64748B] transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t.remove}
          </button>
        ) : null}
      </div>

      {/* 1-click Facing-Swap Suggestion */}
      {suggestedSwap ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-2.5">
          <p className="text-[11px] font-medium text-amber-900">
            {interpolate(t.looksLikeView, { view: suggestedSwapLabel })}
          </p>
          <button
            type="button"
            onClick={() => onSwapWith(slot.view, suggestedSwap)}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] transition-colors hover:bg-slate-800"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            {interpolate(t.swapWithView, { view: suggestedSwapLabel })}
          </button>
        </div>
      ) : null}

      {/* Processing Error */}
      {slot.processingError ? (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800"
        >
          {slot.processingError}
        </div>
      ) : null}

      {/* Blocking Validation Errors */}
      {slot.validation && slot.validation.blockingErrors.length > 0 ? (
        <ul
          aria-label={interpolate(t.blockingIssuesAria, { view: viewLabel })}
          className="mt-3 space-y-1.5 rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-[11px] text-rose-800"
        >
          {slot.validation.blockingErrors.map((err) => (
            <li key={err.code} className="flex items-start gap-1.5">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span>{err.message}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* Soft Warnings */}
      {slot.validation && slot.validation.warnings.length > 0 ? (
        <ul
          aria-label={interpolate(t.warningsAria, { view: viewLabel })}
          className="mt-2.5 space-y-1 rounded-xl border border-amber-200 bg-amber-50/60 p-2.5 text-[11px] text-amber-900"
        >
          {slot.validation.warnings.map((warn) => (
            <li key={warn.code} className="flex items-start gap-1.5">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D98A16]"
                aria-hidden="true"
              />
              <span>{warn.message}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
