'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import {
  getLocalizedDeviationTitle,
  getLocalizedSeverityLabel,
  getLocalizedViewLabel,
  interpolate,
} from '../../lib/i18n/locales';
import { LandmarkEditor } from '../posture/LandmarkEditor';
import { cropCanvasToBody } from '../../lib/cv/body-crop-canvas';
import { normalizeImageToCanvas, renderBlurredJpeg } from '../../lib/cv/image-preprocess';
import { detectPoseOnCanvas } from '../../lib/cv/pose-detector';
import { analyzePosture } from '../../lib/posture/analyze';
import { computeBodyCropRect, remapLandmarksToCrop } from '../../lib/posture/body-crop';
import { deriveFaceBlurBox } from '../../lib/posture/face-blur';
import { getScoreBand } from '../../lib/posture/thresholds';
import {
  VIEW_TYPES,
  type BlurBox,
  type DeviationId,
  type FrontBlurStyle,
  type LandmarkIndex,
  type ManualOverride,
  type OverlayPrimitive,
  type Severity,
  type ViewPoseRecord,
  type ViewType,
} from '../../lib/posture/types';
import { validateViewPose } from '../../lib/posture/validate-pose';
import { uploadPhotoBlob } from '../../lib/storage/client-upload';
import { CaptureChecklist } from './CaptureChecklist';
import { GuidedCameraCapture } from './GuidedCameraCapture';
import { PhotoSlotCard, type PhotoSlotState } from './PhotoSlotCard';

export interface NewAssessmentWizardProps {
  userId: string;
}

export type WizardStep = 1 | 2 | 3;

type ViewUploadStatus = 'idle' | 'rendering' | 'uploading' | 'done' | 'failed';

interface CachedViewUpload {
  cacheKey: string;
  pathname: string;
  byteSize: number;
}

function createEmptySlot(view: ViewType): PhotoSlotState {
  return {
    view,
    status: 'empty',
    file: null,
    unblurredCanvas: null,
    previewUrl: null,
    width: 0,
    height: 0,
    flippedHorizontal: false,
    poseCount: 0,
    autoLandmarks: [],
    worldLandmarks: [],
    manualOverrides: {},
    validation: null,
    faceBlurBox: null,
    delegateUsed: null,
    modelVariantUsed: null,
    processingError: null,
    revision: 0,
  };
}

function createInitialSlots(): Record<ViewType, PhotoSlotState> {
  return {
    front: createEmptySlot('front'),
    left_side: createEmptySlot('left_side'),
    right_side: createEmptySlot('right_side'),
    back: createEmptySlot('back'),
  };
}

function createInitialUploadStatuses(): Record<ViewType, ViewUploadStatus> {
  return {
    front: 'idle',
    left_side: 'idle',
    right_side: 'idle',
    back: 'idle',
  };
}

function generateDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function todayDateInputValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toViewPoseRecord(slot: PhotoSlotState): ViewPoseRecord {
  return {
    view: slot.view,
    imageWidth: slot.width,
    imageHeight: slot.height,
    flippedHorizontal: slot.flippedHorizontal,
    autoLandmarks: slot.autoLandmarks,
    worldLandmarks: slot.worldLandmarks,
    manualOverrides: slot.manualOverrides,
    faceBlurBox: slot.faceBlurBox,
  };
}

function recomputeSlotForView(
  slot: PhotoSlotState,
  targetView: ViewType,
  frontBlurStyle: FrontBlurStyle,
  opts?: { preserveOverrides?: boolean; bumpRevision?: boolean },
): PhotoSlotState {
  const nextRevision = opts?.bumpRevision ? slot.revision + 1 : slot.revision;
  const nextOverrides = opts?.preserveOverrides ? slot.manualOverrides : {};

  if (slot.status !== 'ready' || slot.autoLandmarks.length === 0) {
    return {
      ...slot,
      view: targetView,
      manualOverrides: nextOverrides,
      validation: null,
      faceBlurBox: null,
      revision: nextRevision,
    };
  }

  const aspect = slot.width / Math.max(slot.height, 1);
  const nextBlurBox = deriveFaceBlurBox(targetView, slot.autoLandmarks, aspect, frontBlurStyle);
  const nextRecord: ViewPoseRecord = {
    view: targetView,
    imageWidth: slot.width,
    imageHeight: slot.height,
    flippedHorizontal: slot.flippedHorizontal,
    autoLandmarks: slot.autoLandmarks,
    worldLandmarks: slot.worldLandmarks,
    manualOverrides: nextOverrides,
    faceBlurBox: nextBlurBox,
  };
  const nextValidation = validateViewPose(nextRecord, slot.poseCount);

  return {
    ...slot,
    view: targetView,
    manualOverrides: nextOverrides,
    validation: nextValidation,
    faceBlurBox: nextBlurBox,
    revision: nextRevision,
  };
}

function buildUploadCacheKey(
  slot: PhotoSlotState,
  faceBlurApplied: boolean,
  frontBlurStyle: FrontBlurStyle,
): string {
  return JSON.stringify({
    view: slot.view,
    rev: slot.revision,
    flip: slot.flippedHorizontal,
    blur: faceBlurApplied,
    style: slot.view === 'front' ? frontBlurStyle : null,
    box: faceBlurApplied ? slot.faceBlurBox : null,
  });
}

function buildBlurredPreviewDataUrl(
  slot: PhotoSlotState,
  faceBlurApplied: boolean,
): string {
  const fallback = slot.previewUrl ?? '';
  const source = slot.unblurredCanvas;
  const box = faceBlurApplied ? slot.faceBlurBox : null;

  if (
    !source ||
    !box ||
    typeof document === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    !(source instanceof HTMLCanvasElement)
  ) {
    return fallback;
  }

  try {
    const width = source.width || slot.width;
    const height = source.height || slot.height;
    if (!width || !height) return fallback;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = width;
    previewCanvas.height = height;
    const ctx = previewCanvas.getContext('2d');
    if (!ctx) return fallback;

    ctx.drawImage(source, 0, 0, width, height);

    const rx = Math.max(0, Math.min(width, Math.floor(box.x * width)));
    const ry = Math.max(0, Math.min(height, Math.floor(box.y * height)));
    const rw = Math.max(0, Math.min(width - rx, Math.ceil(box.w * width)));
    const rh = Math.max(0, Math.min(height - ry, Math.ceil(box.h * height)));

    if (rw > 0 && rh > 0) {
      const pixelW = Math.max(2, Math.min(rw, Math.round(rw / 12)));
      const pixelH = Math.max(2, Math.min(rh, Math.round(rh / 12)));
      const scratch = document.createElement('canvas');
      scratch.width = pixelW;
      scratch.height = pixelH;
      const scratchCtx = scratch.getContext('2d');
      if (scratchCtx) {
        scratchCtx.drawImage(source, rx, ry, rw, rh, 0, 0, pixelW, pixelH);
        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(scratch, 0, 0, pixelW, pixelH, rx, ry, rw, rh);
        ctx.restore();
      }
    }

    return previewCanvas.toDataURL('image/jpeg', 0.85) || fallback;
  } catch {
    return fallback;
  }
}

function severityBadgeClass(severity: Severity): string {
  switch (severity) {
    case 'severe':
      return 'bg-rose-50 text-rose-700 ring-rose-200';
    case 'moderate':
      return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'mild':
      return 'bg-yellow-50 text-amber-800 ring-yellow-200';
    case 'normal':
    default:
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  }
}

function scoreColorClass(score: number): string {
  const band = getScoreBand(score);
  if (band === 'green') return 'text-[#16A34A]';
  if (band === 'amber') return 'text-[#D98A16]';
  return 'text-[#DC2626]';
}

export function NewAssessmentWizard({ userId }: NewAssessmentWizardProps) {
  const router = useRouter();
  const { locale, dir, messages } = useI18n();
  const t = messages.wizard;
  const initialDateRef = useRef<string>(todayDateInputValue());
  const draftIdRef = useRef<string>(generateDraftId());
  const slotSeqRef = useRef<Record<ViewType, number>>({
    front: 0,
    left_side: 0,
    right_side: 0,
    back: 0,
  });
  const frontBlurStyleRef = useRef<FrontBlurStyle>('full_face');
  const uploadedCacheRef = useRef<Partial<Record<ViewType, CachedViewUpload>>>({});

  const [step, setStep] = useState<WizardStep>(1);
  const [captureMode, setCaptureMode] = useState<'upload' | 'camera'>('upload');
  const [pendingAutoAdvance, setPendingAutoAdvance] = useState<boolean>(false);
  const [faceBlurApplied, setFaceBlurApplied] = useState<boolean>(true);
  const [frontBlurStyle, setFrontBlurStyle] = useState<FrontBlurStyle>('full_face');
  const [slots, setSlots] = useState<Record<ViewType, PhotoSlotState>>(createInitialSlots);

  // Automatically default to hands-free front-camera guided capture on mobile phones
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const isPhone = window.matchMedia('(max-width: 767px)').matches;
    if (isPhone) {
      setCaptureMode('camera');
    }
  }, []);

  const [activeView, setActiveView] = useState<ViewType>('front');
  const [selectedDeviationId, setSelectedDeviationId] = useState<DeviationId | null>(null);

  const [label, setLabel] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [takenAtDate, setTakenAtDate] = useState<string>(initialDateRef.current);

  const [saving, setSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploadStatuses, setUploadStatuses] = useState<Record<ViewType, ViewUploadStatus>>(
    createInitialUploadStatuses,
  );

  const validCount = VIEW_TYPES.filter(
    (v) => slots[v].status === 'ready' && slots[v].validation?.valid === true,
  ).length;
  const anyDetecting = VIEW_TYPES.some((v) => slots[v].status === 'detecting');
  const allViewsValid = validCount === VIEW_TYPES.length && !anyDetecting;

  useEffect(() => {
    if (!pendingAutoAdvance || anyDetecting) return;
    setPendingAutoAdvance(false);
    if (allViewsValid) {
      setStep(2);
    }
  }, [pendingAutoAdvance, anyDetecting, allViewsValid]);

  const liveAnalysis = useMemo(() => {
    const allHaveLandmarks = VIEW_TYPES.every(
      (v) =>
        slots[v].status === 'ready' &&
        slots[v].autoLandmarks.length >= 33 &&
        slots[v].worldLandmarks.length >= 33,
    );
    if (!allHaveLandmarks) {
      return null;
    }
    return analyzePosture({
      front: toViewPoseRecord(slots.front),
      left_side: toViewPoseRecord(slots.left_side),
      right_side: toViewPoseRecord(slots.right_side),
      back: toViewPoseRecord(slots.back),
    });
  }, [slots]);

  const activeSlot = slots[activeView];

  const activeViewOverlays = useMemo<OverlayPrimitive[]>(() => {
    if (!liveAnalysis) return [];
    if (selectedDeviationId) {
      const selected = liveAnalysis.deviations.find((d) => d.id === selectedDeviationId);
      if (selected && selected.primaryView === activeView) {
        return selected.overlays;
      }
    }
    return liveAnalysis.deviations
      .filter((d) => d.detected && d.primaryView === activeView)
      .flatMap((d) => d.overlays);
  }, [liveAnalysis, selectedDeviationId, activeView]);

  const activeEditorPreviewUrl = useMemo(
    () => buildBlurredPreviewDataUrl(activeSlot, faceBlurApplied),
    [activeSlot, faceBlurApplied],
  );

  async function processSlotFile(view: ViewType, file: File, flippedHorizontal: boolean) {
    const seq = ++slotSeqRef.current[view];
    delete uploadedCacheRef.current[view];

    setSlots((prev) => ({
      ...prev,
      [view]: {
        ...prev[view],
        view,
        status: 'detecting',
        file,
        flippedHorizontal,
        processingError: null,
        manualOverrides: {},
      },
    }));

    try {
      // 1. Normalize EXIF & optional horizontal flip onto an UNBLURRED working canvas
      const processed = await normalizeImageToCanvas(file, { flippedHorizontal });
      // 2. Run MediaPipe pose detection on the UNBLURRED canvas
      const detection = await detectPoseOnCanvas(processed.canvas);

      if (seq !== slotSeqRef.current[view]) {
        return;
      }

      const rawRecord: ViewPoseRecord = {
        view,
        imageWidth: processed.width,
        imageHeight: processed.height,
        flippedHorizontal,
        autoLandmarks: detection.landmarks,
        worldLandmarks: detection.worldLandmarks,
        manualOverrides: {},
        faceBlurBox: null,
      };
      const rawValidation = validateViewPose(rawRecord, detection.poseCount);

      // 3. Auto-crop tightly onto the user's body when a single full body is in frame
      let workingCanvas = processed.canvas;
      let workingWidth = processed.width;
      let workingHeight = processed.height;
      let workingLandmarks = detection.landmarks;

      const hasFrameBlockingError = rawValidation.blockingErrors.some(
        (e) =>
          e.code === 'out_of_frame' ||
          e.code === 'head_cropped' ||
          e.code === 'feet_cropped' ||
          e.code === 'no_pose_detected' ||
          e.code === 'multiple_poses',
      );
      let didCrop = false;

      if (
        detection.poseCount === 1 &&
        detection.landmarks.length >= 33 &&
        !hasFrameBlockingError
      ) {
        const cropRect = computeBodyCropRect(
          detection.landmarks,
          processed.width,
          processed.height,
        );
        if (cropRect) {
          const cropped = cropCanvasToBody(processed.canvas, cropRect);
          if (cropped) {
            workingCanvas = cropped.canvas;
            workingWidth = cropped.width;
            workingHeight = cropped.height;
            workingLandmarks = remapLandmarksToCrop(
              detection.landmarks,
              cropRect,
              processed.width,
              processed.height,
            );
            didCrop = true;
          }
        }
      }

      const aspect = workingWidth / Math.max(workingHeight, 1);
      const faceBlurBox: BlurBox | null = deriveFaceBlurBox(
        view,
        workingLandmarks,
        aspect,
        frontBlurStyleRef.current,
      );

      const validation = didCrop
        ? validateViewPose(
            {
              view,
              imageWidth: workingWidth,
              imageHeight: workingHeight,
              flippedHorizontal,
              autoLandmarks: workingLandmarks,
              worldLandmarks: detection.worldLandmarks,
              manualOverrides: {},
              faceBlurBox,
            },
            detection.poseCount,
          )
        : rawValidation;

      let previewUrl = '';
      try {
        if (typeof workingCanvas.toDataURL === 'function') {
          previewUrl = workingCanvas.toDataURL('image/jpeg', 0.85);
        }
      } catch {
        previewUrl = '';
      }

      setSlots((prev) => ({
        ...prev,
        [view]: {
          view,
          status: 'ready',
          file,
          unblurredCanvas: workingCanvas,
          previewUrl,
          width: workingWidth,
          height: workingHeight,
          flippedHorizontal,
          poseCount: detection.poseCount,
          autoLandmarks: workingLandmarks,
          worldLandmarks: detection.worldLandmarks,
          manualOverrides: {},
          validation,
          faceBlurBox,
          delegateUsed: detection.delegateUsed,
          modelVariantUsed: detection.modelVariantUsed,
          processingError: null,
          revision: prev[view].revision + 1,
        },
      }));
    } catch (err) {
      if (seq !== slotSeqRef.current[view]) {
        return;
      }
      const message =
        err instanceof Error ? err.message : t.slot.processingError;
      setSlots((prev) => ({
        ...prev,
        [view]: {
          ...prev[view],
          status: 'error',
          validation: null,
          faceBlurBox: null,
          processingError: message,
          revision: prev[view].revision + 1,
        },
      }));
    }
  }

  function handleFileSelected(view: ViewType, file: File) {
    void processSlotFile(view, file, false);
  }

  function handleToggleFlip(view: ViewType) {
    const slot = slots[view];
    if (!slot.file || slot.status === 'detecting') return;
    void processSlotFile(view, slot.file, !slot.flippedHorizontal);
  }

  function handleClearSlot(view: ViewType) {
    slotSeqRef.current[view] += 1;
    delete uploadedCacheRef.current[view];
    setSlots((prev) => ({
      ...prev,
      [view]: createEmptySlot(view),
    }));
  }

  function handleSwapViews(fromView: ViewType, toView: ViewType) {
    if (fromView === toView) return;
    delete uploadedCacheRef.current[fromView];
    delete uploadedCacheRef.current[toView];

    setSlots((prev) => {
      const fromSlot = prev[fromView];
      const toSlot = prev[toView];

      return {
        ...prev,
        [fromView]: recomputeSlotForView(toSlot, fromView, frontBlurStyleRef.current, {
          preserveOverrides: false,
          bumpRevision: true,
        }),
        [toView]: recomputeSlotForView(fromSlot, toView, frontBlurStyleRef.current, {
          preserveOverrides: false,
          bumpRevision: true,
        }),
      };
    });
  }

  function handleFaceBlurChange(nextApplied: boolean) {
    setFaceBlurApplied(nextApplied);
    uploadedCacheRef.current = {};
  }

  function handleFrontBlurStyleChange(nextStyle: FrontBlurStyle) {
    frontBlurStyleRef.current = nextStyle;
    setFrontBlurStyle(nextStyle);
    delete uploadedCacheRef.current.front;

    // Recompute BOTH validateViewPose and deriveFaceBlurBox for the front slot
    setSlots((prev) => ({
      ...prev,
      front: recomputeSlotForView(prev.front, 'front', nextStyle, {
        preserveOverrides: true,
        bumpRevision: true,
      }),
    }));
  }

  function handleManualOverridesChange(
    view: ViewType,
    nextOverrides: Partial<Record<LandmarkIndex, ManualOverride>>,
  ) {
    setSlots((prev) => {
      const current = prev[view];
      const updatedRecord: ViewPoseRecord = {
        ...toViewPoseRecord(current),
        manualOverrides: nextOverrides,
      };
      const updatedValidation =
        current.status === 'ready'
          ? validateViewPose(updatedRecord, current.poseCount)
          : current.validation;
      return {
        ...prev,
        [view]: {
          ...current,
          manualOverrides: nextOverrides,
          validation: updatedValidation,
        },
      };
    });
  }

  function handleResetViewLandmarks(view: ViewType) {
    handleManualOverridesChange(view, {});
  }

  function handleResetAllLandmarks() {
    setSlots((prev) => {
      const next = { ...prev };
      for (const view of VIEW_TYPES) {
        const current = prev[view];
        if (current.status === 'ready') {
          const clearedRecord: ViewPoseRecord = {
            ...toViewPoseRecord(current),
            manualOverrides: {},
          };
          next[view] = {
            ...current,
            manualOverrides: {},
            validation: validateViewPose(clearedRecord, current.poseCount),
          };
        }
      }
      return next;
    });
  }

  async function handleSaveAssessment() {
    if (!allViewsValid || saving) return;

    setStep(3);
    setSaving(true);
    setSaveError(null);

    const nextStatuses: Record<ViewType, ViewUploadStatus> = { ...createInitialUploadStatuses() };
    for (const view of VIEW_TYPES) {
      const cacheKey = buildUploadCacheKey(slots[view], faceBlurApplied, frontBlurStyle);
      if (uploadedCacheRef.current[view]?.cacheKey === cacheKey) {
        nextStatuses[view] = 'done';
      }
    }
    setUploadStatuses(nextStatuses);

    const uploadedByView: Partial<Record<ViewType, { pathname: string; byteSize: number }>> = {};

    try {
      // Strictly sequential per-view blur baking BEFORE upload, reusing cached uploads on retry
      for (const view of VIEW_TYPES) {
        const slot = slots[view];
        if (!slot.unblurredCanvas) {
          throw new Error(
            interpolate(t.step3.missingImageError, {
              view: getLocalizedViewLabel(view, locale),
            }),
          );
        }

        const cacheKey = buildUploadCacheKey(slot, faceBlurApplied, frontBlurStyle);
        const cached = uploadedCacheRef.current[view];

        if (cached && cached.cacheKey === cacheKey) {
          uploadedByView[view] = { pathname: cached.pathname, byteSize: cached.byteSize };
          setUploadStatuses((prev) => ({ ...prev, [view]: 'done' }));
          continue;
        }

        setUploadStatuses((prev) => ({ ...prev, [view]: 'rendering' }));
        const blurBoxToBake = faceBlurApplied ? slot.faceBlurBox : null;
        const jpegBlob = await renderBlurredJpeg(slot.unblurredCanvas, blurBoxToBake);

        setUploadStatuses((prev) => ({ ...prev, [view]: 'uploading' }));
        const pathname = `users/${userId}/assessments/${draftIdRef.current}/${view}.jpg`;
        let uploaded: { pathname: string; byteSize: number };
        try {
          uploaded = await uploadPhotoBlob(jpegBlob, pathname);
        } catch (uploadErr) {
          setUploadStatuses((prev) => ({ ...prev, [view]: 'failed' }));
          throw uploadErr;
        }

        uploadedCacheRef.current[view] = {
          cacheKey,
          pathname: uploaded.pathname,
          byteSize: uploaded.byteSize,
        };
        uploadedByView[view] = { pathname: uploaded.pathname, byteSize: uploaded.byteSize };
        setUploadStatuses((prev) => ({ ...prev, [view]: 'done' }));
      }

      const takenAtIso =
        takenAtDate && takenAtDate !== initialDateRef.current
          ? `${takenAtDate}T12:00:00.000Z`
          : new Date().toISOString();

      const buildViewPayload = (view: ViewType) => {
        const slot = slots[view];
        const uploaded = uploadedByView[view]!;
        return {
          view,
          blobPathname: uploaded.pathname,
          blobByteSize: uploaded.byteSize,
          imageWidth: slot.width,
          imageHeight: slot.height,
          flippedHorizontal: slot.flippedHorizontal,
          autoLandmarks: slot.autoLandmarks,
          worldLandmarks: slot.worldLandmarks,
          manualOverrides: slot.manualOverrides,
          faceBlurBox: faceBlurApplied ? slot.faceBlurBox : null,
          validationWarnings: slot.validation?.warnings.map((w) => w.message) ?? [],
        };
      };

      const res = await fetch('/api/assessments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: label.trim() ? label.trim() : null,
          notes: notes.trim() ? notes.trim() : null,
          takenAt: takenAtIso,
          faceBlurApplied,
          views: {
            front: buildViewPayload('front'),
            left_side: buildViewPayload('left_side'),
            right_side: buildViewPayload('right_side'),
            back: buildViewPayload('back'),
          },
        }),
      });

      if (!res.ok) {
        let errMsg = `${t.step3.saveFailed} (${res.status})`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) errMsg = data.error;
        } catch {
          // Use status fallback
        }
        throw new Error(errMsg);
      }

      const created = (await res.json()) as { id: string };
      router.push(`/assessments/${created.id}`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t.step3.saveFailed);
      setSaving(false);
    }
  }

  const totalOverridesCount = VIEW_TYPES.reduce(
    (sum, v) => sum + Object.keys(slots[v].manualOverrides).length,
    0,
  );

  const steps: ReadonlyArray<{ step: WizardStep; label: string }> = [
    { step: 1, label: t.steps.step1 },
    { step: 2, label: t.steps.step2 },
    { step: 3, label: t.steps.step3 },
  ];

  return (
    <div className="space-y-6">
      {/* Page Heading & 3-Step Progress Indicator */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#0F172A]">{t.title}</h1>
          <p className="mt-0.5 text-sm text-[#64748B]">{t.subtitle}</p>
        </div>

        <nav aria-label={t.progressAria} className="flex flex-wrap items-center gap-2">
          {steps.map((item, idx) => {
            const isCurrent = step === item.step;
            const isComplete = step > item.step;
            return (
              <div key={item.step} className="flex items-center gap-2">
                <span
                  aria-current={isCurrent ? 'step' : undefined}
                  className={
                    isCurrent
                      ? 'inline-flex items-center gap-1.5 rounded-full bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF]'
                      : isComplete
                        ? 'inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200'
                        : 'inline-flex items-center gap-1.5 rounded-full bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#64748B] ring-1 ring-inset ring-[#E2E8F0]'
                  }
                >
                  {isComplete ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                  ) : null}
                  {item.label}
                </span>
                {idx < steps.length - 1 ? (
                  <span aria-hidden="true" className="hidden text-xs text-slate-300 sm:inline">
                    {dir === 'rtl' ? '←' : '→'}
                  </span>
                ) : null}
              </div>
            );
          })}
        </nav>
      </div>

      {/* STEP 1: Capture or Upload 4 Photos */}
      {step === 1 ? (
        <div className="space-y-6">
          <CaptureChecklist
            faceBlurApplied={faceBlurApplied}
            frontBlurStyle={frontBlurStyle}
            onFaceBlurChange={handleFaceBlurChange}
            onFrontBlurStyleChange={handleFrontBlurStyleChange}
          />

          {/* Capture Mode Switcher (Guided Front Camera defaults on mobile phones) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label={t.inputMethodAria}
              className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-1 shadow-xs"
            >
              <button
                type="button"
                aria-pressed={captureMode === 'camera'}
                onClick={() => setCaptureMode('camera')}
                className={
                  captureMode === 'camera'
                    ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF]'
                    : 'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]'
                }
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                {t.modeCamera}
              </button>
              <button
                type="button"
                aria-pressed={captureMode === 'upload'}
                onClick={() => setCaptureMode('upload')}
                className={
                  captureMode === 'upload'
                    ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF]'
                    : 'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:text-[#0F172A]'
                }
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {t.modeUpload}
              </button>
            </div>
          </div>

          {captureMode === 'camera' ? (
            <GuidedCameraCapture
              onCaptureView={(view, file) => {
                void handleFileSelected(view, file);
              }}
              onSequenceComplete={() => {
                setCaptureMode('upload');
                setPendingAutoAdvance(true);
              }}
              onSwitchToUpload={() => setCaptureMode('upload')}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {VIEW_TYPES.map((view) => (
                <PhotoSlotCard
                  key={view}
                  slot={slots[view]}
                  faceBlurApplied={faceBlurApplied}
                  onFileSelected={handleFileSelected}
                  onToggleFlip={handleToggleFlip}
                  onSwapWith={handleSwapViews}
                  onClear={handleClearSlot}
                />
              ))}
            </div>
          )}

          {/* Step 1 Footer CTA */}
          <div className="flex flex-col items-stretch justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] px-5 py-4 shadow-xs sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5 text-sm">
              {allViewsValid ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
                  <span className="font-semibold text-[#0F172A]">{t.allViewsValid}</span>
                </>
              ) : (
                <span className="text-[#64748B]">
                  <strong className="font-semibold text-[#0F172A]">
                    {interpolate(t.viewsValidatedPrefix, { count: validCount })}
                  </strong>{' '}
                  {t.viewsValidatedSuffix}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!allViewsValid}
              onClick={() => setStep(2)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {t.reviewLandmarks}
              <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* STEP 2: Verify & Adjust Landmarks (3-Column Clinical Workspace) */}
      {step === 2 ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: View Tabs + Privacy & Photo Controls */}
          <aside className="space-y-4 lg:col-span-3">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                {t.step2.captureViews}
              </div>

              <div role="tablist" aria-label={t.step2.postureViewsAria} className="mt-3 space-y-1.5">
                {VIEW_TYPES.map((view) => {
                  const slot = slots[view];
                  const isActive = activeView === view;
                  const overridesLen = Object.keys(slot.manualOverrides).length;
                  const isValid = slot.validation?.valid === true;

                  return (
                    <button
                      key={view}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveView(view)}
                      className={
                        isActive
                          ? 'flex w-full items-center justify-between rounded-xl bg-[#0F172A] px-3 py-2.5 text-start text-sm font-semibold text-[#FFFFFF] transition-colors'
                          : 'flex w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-start text-sm font-medium text-[#0F172A] transition-colors hover:bg-slate-100'
                      }
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full ${
                            isValid ? 'bg-[#10B981]' : 'bg-rose-500'
                          }`}
                        />
                        {getLocalizedViewLabel(view, locale)}
                      </span>
                      {overridesLen > 0 ? (
                        <span
                          className={
                            isActive
                              ? 'rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-medium text-white'
                              : 'rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700'
                          }
                        >
                          {interpolate(messages.common.editedCount, { count: overridesLen })}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Privacy & Adjustment Controls */}
            <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-xs">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                {t.step2.privacyControls}
              </div>

              <div className="space-y-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-[#0F172A]">
                  <span>{messages.checklist.blurFaceLabel}</span>
                  <input
                    type="checkbox"
                    checked={faceBlurApplied}
                    onChange={(e) => handleFaceBlurChange(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#10B981]"
                  />
                </label>

                <p
                  className={
                    faceBlurApplied
                      ? 'text-[11px] font-medium text-emerald-700'
                      : 'text-[11px] font-medium text-amber-800'
                  }
                >
                  {faceBlurApplied ? messages.checklist.faceBlurOn : messages.checklist.faceBlurOff}
                </p>

                {faceBlurApplied ? (
                  <div
                    role="group"
                    aria-label={messages.checklist.blurStylePresetAria}
                    className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      aria-pressed={frontBlurStyle === 'full_face'}
                      onClick={() => handleFrontBlurStyleChange('full_face')}
                      className={
                        frontBlurStyle === 'full_face'
                          ? 'rounded-md bg-[#0F172A] px-2 py-1 font-semibold text-[#FFFFFF]'
                          : 'rounded-md px-2 py-1 font-medium text-[#64748B] hover:text-[#0F172A]'
                      }
                    >
                      {messages.checklist.fullFace}
                    </button>
                    <button
                      type="button"
                      aria-pressed={frontBlurStyle === 'eye_strip'}
                      onClick={() => handleFrontBlurStyleChange('eye_strip')}
                      className={
                        frontBlurStyle === 'eye_strip'
                          ? 'rounded-md bg-[#0F172A] px-2 py-1 font-semibold text-[#FFFFFF]'
                          : 'rounded-md px-2 py-1 font-medium text-[#64748B] hover:text-[#0F172A]'
                      }
                    >
                      {messages.checklist.eyeStrip}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!activeSlot.file || activeSlot.status === 'detecting'}
                  onClick={() => handleToggleFlip(activeView)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {interpolate(t.step2.mirrorFlipView, {
                    view: getLocalizedViewLabel(activeView, locale),
                  })}
                </button>

                <button
                  type="button"
                  disabled={totalOverridesCount === 0}
                  onClick={handleResetAllLandmarks}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.step2.resetAllLandmarks}
                </button>

                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                  {t.step2.backToPhotos}
                </button>
              </div>
            </div>
          </aside>

          {/* Center Column: Interactive LandmarkEditor */}
          <section
            aria-label={t.step2.editorSectionAria}
            className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-xs lg:col-span-5"
          >
            {activeSlot.status === 'detecting' ? (
              <div className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-xl bg-[#F8FAFC]">
                <Loader2 className="h-6 w-6 animate-spin text-[#0F172A]" aria-hidden="true" />
                <p className="text-xs font-medium text-[#64748B]">{t.step2.redetecting}</p>
              </div>
            ) : (
              <LandmarkEditor
                view={activeView}
                src={activeEditorPreviewUrl}
                imageWidth={activeSlot.width}
                imageHeight={activeSlot.height}
                autoLandmarks={activeSlot.autoLandmarks}
                manualOverrides={activeSlot.manualOverrides}
                overlays={activeViewOverlays}
                onChange={(next) => handleManualOverridesChange(activeView, next)}
                onResetView={() => handleResetViewLandmarks(activeView)}
              />
            )}

            {activeSlot.validation && !activeSlot.validation.valid ? (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
              >
                {activeSlot.validation.blockingErrors.map((err) => (
                  <p key={err.code}>{err.message}</p>
                ))}
              </div>
            ) : null}
          </section>

          {/* Right Column: Live Analysis Preview & Save Assessment CTA */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#0F172A]">{t.step2.livePreviewTitle}</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  <CheckCircle2 className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
                  {interpolate(t.step2.viewsValidBadge, { count: validCount })}
                </span>
              </div>

              {liveAnalysis ? (
                <>
                  {/* Score Hero */}
                  <div className="mt-4 flex items-baseline justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
                        {t.step2.estimatedScore}
                      </p>
                      <p
                        data-testid="live-analysis-score"
                        className={`mt-1 text-3xl font-bold tabular-nums tracking-tight ${scoreColorClass(
                          liveAnalysis.score,
                        )}`}
                      >
                        {liveAnalysis.score.toFixed(1)}%
                      </p>
                    </div>
                    <div className="text-end">
                      <span className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] ring-1 ring-inset ring-[#E2E8F0]">
                        {liveAnalysis.deviationsCount}{' '}
                        {liveAnalysis.deviationsCount === 1
                          ? messages.common.deviationSingular
                          : messages.common.deviationPlural}
                      </span>
                    </div>
                  </div>

                  {/* Camera roll / global warnings */}
                  {liveAnalysis.estimatedCameraRollDeg !== null ? (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D98A16]"
                        aria-hidden="true"
                      />
                      <span>
                        {interpolate(t.step2.cameraTiltWarning, {
                          deg: Math.abs(liveAnalysis.estimatedCameraRollDeg).toFixed(1),
                        })}
                      </span>
                    </div>
                  ) : null}

                  {/* Live 10-deviation angle list */}
                  <div className="mt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      {t.step2.liveAnglesTitle}
                    </p>
                    <ul className="mt-2 max-h-60 divide-y divide-[#E2E8F0] overflow-y-auto rounded-xl border border-[#E2E8F0]">
                      {liveAnalysis.deviations.map((dev) => {
                        const isSelected = selectedDeviationId === dev.id;
                        return (
                          <li key={dev.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDeviationId(isSelected ? null : dev.id);
                                setActiveView(dev.primaryView);
                              }}
                              className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-xs transition-colors ${
                                isSelected ? 'bg-slate-100' : 'bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                              }`}
                            >
                              <span className="truncate font-medium text-[#0F172A]">
                                {getLocalizedDeviationTitle(dev.id, dev.direction, locale)}
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                <span className="font-mono text-[11px] font-semibold tabular-nums text-[#0F172A]">
                                  {dev.absMetricDeg.toFixed(1)}°
                                </span>
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${severityBadgeClass(
                                    dev.severity,
                                  )}`}
                                >
                                  {getLocalizedSeverityLabel(dev.severity, locale)}
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </>
              ) : null}

              {/* Assessment Metadata Form */}
              <div className="mt-4 space-y-3 border-t border-[#E2E8F0] pt-4">
                <div>
                  <label
                    htmlFor="assessment-label"
                    className="block text-xs font-semibold text-[#0F172A]"
                  >
                    {t.step2.labelField}{' '}
                    <span className="font-normal text-[#64748B]">{messages.common.optional}</span>
                  </label>
                  <input
                    id="assessment-label"
                    type="text"
                    maxLength={120}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder={t.step2.labelPlaceholder}
                    className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="assessment-date"
                    className="block text-xs font-semibold text-[#0F172A]"
                  >
                    {t.step2.captureDateField}
                  </label>
                  <input
                    id="assessment-date"
                    type="date"
                    value={takenAtDate}
                    onChange={(e) => setTakenAtDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="assessment-notes"
                    className="block text-xs font-semibold text-[#0F172A]"
                  >
                    {t.step2.notesField}{' '}
                    <span className="font-normal text-[#64748B]">{messages.common.optional}</span>
                  </label>
                  <textarea
                    id="assessment-notes"
                    rows={2}
                    maxLength={2000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t.step2.notesPlaceholder}
                    className="mt-1 w-full resize-none rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={!allViewsValid || saving}
                onClick={() => void handleSaveAssessment()}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                {t.step2.saveAssessment}
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* STEP 3: Save Report (Blur-Before-Upload & Persistence Status) */}
      {step === 3 ? (
        <section
          aria-label={t.step3.savingSectionAria}
          className="mx-auto max-w-xl rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-xs"
        >
          <div className="flex items-center gap-3">
            {saveError ? (
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-[#10B981]">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              </div>
            )}
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {saveError ? t.step3.uploadInterrupted : t.step3.savingTitle}
              </h2>
              <p className="text-xs text-[#64748B]">
                {faceBlurApplied ? t.step3.savingBlurSubtitle : t.step3.savingPlainSubtitle}
              </p>
            </div>
          </div>

          <ul className="mt-5 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
            {VIEW_TYPES.map((view) => {
              const st = uploadStatuses[view];
              return (
                <li
                  key={view}
                  className="flex items-center justify-between px-4 py-2.5 text-xs"
                >
                  <span className="font-semibold text-[#0F172A]">
                    {getLocalizedViewLabel(view, locale)}
                  </span>
                  <span className="flex items-center gap-1.5 font-medium">
                    {st === 'done' ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
                        <span className="text-emerald-700">{t.step3.statusUploaded}</span>
                      </>
                    ) : st === 'rendering' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F172A]" aria-hidden="true" />
                        <span className="text-[#0F172A]">
                          {faceBlurApplied && view !== 'back'
                            ? t.step3.statusApplyingBlur
                            : t.step3.statusEncoding}
                        </span>
                      </>
                    ) : st === 'uploading' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F172A]" aria-hidden="true" />
                        <span className="text-[#0F172A]">{t.step3.statusUploading}</span>
                      </>
                    ) : st === 'failed' ? (
                      <>
                        <AlertCircle className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
                        <span className="text-rose-700">{t.step3.statusFailed}</span>
                      </>
                    ) : (
                      <span className="text-[#64748B]">{t.step3.statusQueued}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>

          {saveError ? (
            <div className="mt-4 space-y-3">
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                {saveError}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSaveError(null);
                    setStep(2);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                  {t.step3.backToLandmarks}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveAssessment()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.step3.retrySave}
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
