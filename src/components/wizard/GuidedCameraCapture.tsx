'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ViewType } from '../../lib/posture/types';

export const GUIDED_CAPTURE_SEQUENCE: readonly ViewType[] = [
  'front',
  'left_side',
  'back',
  'right_side',
] as const;

export interface GuidedPoseStep {
  view: ViewType;
  shortLabel: string;
  headline: string;
  instruction: string;
  spokenPrompt: string;
}

export const GUIDED_POSE_STEPS: Record<ViewType, GuidedPoseStep> = {
  front: {
    view: 'front',
    shortLabel: 'Front',
    headline: 'Face the camera',
    instruction: 'Stand relaxed facing the front camera, feet hip-width apart, arms at your sides.',
    spokenPrompt: 'Step 1: Front view. Face the camera squarely and stand naturally.',
  },
  left_side: {
    view: 'left_side',
    shortLabel: 'Left Side',
    headline: 'Turn 90° — Left side',
    instruction: 'Turn 90° to your right so your left side faces the camera. Look straight ahead.',
    spokenPrompt: 'Step 2: Left side view. Turn 90 degrees so your left side faces the camera.',
  },
  back: {
    view: 'back',
    shortLabel: 'Back',
    headline: 'Turn around — Back view',
    instruction: 'Turn another 90° so your back faces the camera. Keep your head level.',
    spokenPrompt: 'Step 3: Back view. Turn around so your back faces the camera.',
  },
  right_side: {
    view: 'right_side',
    shortLabel: 'Right Side',
    headline: 'Turn 90° — Right side',
    instruction: 'Turn 90° so your right side faces the camera. Look straight ahead.',
    spokenPrompt: 'Step 4: Right side view. Turn 90 degrees so your right side faces the camera.',
  },
};

export interface GuidedCameraCaptureProps {
  defaultCountdownSeconds?: number;
  transitionMs?: number;
  onCaptureView: (view: ViewType, file: File) => void | Promise<void>;
  onSequenceComplete: () => void;
  onSwitchToUpload: () => void;
}

type CapturePhase = 'setup' | 'opening' | 'ready' | 'countdown' | 'transition' | 'complete';

function speakText(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Speech synthesis is optional progressive enhancement
  }
}

function playTone(freq: number, durationSec: number, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, Math.ceil((durationSec + 0.1) * 1000));
  } catch {
    // Web Audio is optional progressive enhancement
  }
}

export function GuidedCameraCapture({
  defaultCountdownSeconds = 5,
  transitionMs = 1800,
  onCaptureView,
  onSequenceComplete,
  onSwitchToUpload,
}: GuidedCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [phase, setPhase] = useState<CapturePhase>('setup');
  const [countdownDuration, setCountdownDuration] = useState<number>(defaultCountdownSeconds);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(defaultCountdownSeconds);
  const [paused, setPaused] = useState<boolean>(false);
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [capturedViews, setCapturedViews] = useState<ViewType[]>([]);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const currentView = GUIDED_CAPTURE_SEQUENCE[Math.min(stepIndex, GUIDED_CAPTURE_SEQUENCE.length - 1)];
  const currentPose = GUIDED_POSE_STEPS[currentView];

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    clearPendingTimer();
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cleanup errors
      }
    }
  }, [clearPendingTimer]);

  // Ensure camera tracks are always stopped on unmount
  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Attach active MediaStream whenever the <video> mounts
  useEffect(() => {
    if (
      (phase === 'ready' || phase === 'countdown' || phase === 'transition') &&
      videoRef.current &&
      streamRef.current
    ) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        void videoRef.current.play().catch(() => {});
      }
    }
  }, [phase]);

  const handleOpenCamera = async () => {
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraError('Camera access is not available in this browser. You can upload 4 photos instead.');
      return;
    }

    setPhase('opening');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1080 },
          height: { ideal: 1440 },
        },
      });
      streamRef.current = stream;
      setCapturedViews([]);
      setStepIndex(0);
      setPaused(false);
      setPhase('ready');
    } catch (err) {
      setPhase('setup');
      setCameraError(
        err instanceof Error
          ? `Could not access front camera: ${err.message}`
          : 'Could not access front camera. Check permissions or upload photos instead.',
      );
    }
  };

  const captureCurrentFrame = useCallback(
    async (view: ViewType): Promise<File | null> => {
      const video = videoRef.current;
      if (!video) return null;

      const width = video.videoWidth || 720;
      const height = video.videoHeight || 1280;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // Capture raw unmirrored sensor frame so anatomical left/right matches MediaPipe contract
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92);
      });
      if (!blob) return null;

      return new File([blob], `${view}.jpg`, { type: 'image/jpeg' });
    },
    [],
  );

  const handleStartSequence = () => {
    setCapturedViews([]);
    setStepIndex(0);
    setPaused(false);
    setSecondsLeft(countdownDuration);
    setPhase('countdown');
    speakText(GUIDED_POSE_STEPS[GUIDED_CAPTURE_SEQUENCE[0]].spokenPrompt, voiceEnabled);
  };

  const handleCancelCamera = () => {
    stopCameraStream();
    setPhase('setup');
    setPaused(false);
  };

  // Drive countdown ticks and pose transitions cleanly
  useEffect(() => {
    if (paused) {
      clearPendingTimer();
      return;
    }

    if (phase === 'countdown') {
      if (secondsLeft > 0) {
        playTone(660, 0.08, voiceEnabled);
        timerRef.current = setTimeout(() => {
          setSecondsLeft((prev) => prev - 1);
        }, 1000);
        return () => clearPendingTimer();
      }

      // secondsLeft === 0 -> snap photo!
      let cancelled = false;
      const viewToCapture = GUIDED_CAPTURE_SEQUENCE[stepIndex];
      setShutterFlash(true);
      playTone(1046, 0.14, voiceEnabled);

      void (async () => {
        const file = await captureCurrentFrame(viewToCapture);
        if (cancelled) return;
        setShutterFlash(false);

        if (file) {
          void onCaptureView(viewToCapture, file);
        }

        setCapturedViews((prev) =>
          prev.includes(viewToCapture) ? prev : [...prev, viewToCapture],
        );

        const nextIdx = stepIndex + 1;
        if (nextIdx >= GUIDED_CAPTURE_SEQUENCE.length) {
          speakText('All 4 photos captured. Analyzing your posture.', voiceEnabled);
          stopCameraStream();
          setPhase('complete');
          onSequenceComplete();
        } else {
          setStepIndex(nextIdx);
          setPhase('transition');
          speakText(
            `Captured! ${GUIDED_POSE_STEPS[GUIDED_CAPTURE_SEQUENCE[nextIdx]].spokenPrompt}`,
            voiceEnabled,
          );
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    if (phase === 'transition') {
      timerRef.current = setTimeout(() => {
        setSecondsLeft(countdownDuration);
        setPhase('countdown');
      }, transitionMs);
      return () => clearPendingTimer();
    }

    return undefined;
  }, [
    phase,
    secondsLeft,
    paused,
    stepIndex,
    countdownDuration,
    transitionMs,
    voiceEnabled,
    captureCurrentFrame,
    onCaptureView,
    onSequenceComplete,
    stopCameraStream,
    clearPendingTimer,
  ]);

  if (phase === 'setup' || phase === 'opening') {
    return (
      <section
        aria-label="Guided front-camera posture capture"
        className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#10B981] ring-1 ring-inset ring-emerald-200">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-[#0F172A]">
                Hands-Free Front Camera Capture
              </h2>
              <p className="mt-0.5 text-sm text-[#64748B]">
                Place your phone upright at waist-to-chest height using the front camera. Step back
                ~2 meters so your full body fits in frame — once you tap Ready, the app captures all
                4 poses automatically with a countdown timer for each shot.
              </p>
            </div>
          </div>

          {/* 4-Pose Sequence Preview */}
          <ol className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {GUIDED_CAPTURE_SEQUENCE.map((view, idx) => {
              const info = GUIDED_POSE_STEPS[view];
              return (
                <li
                  key={view}
                  className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#10B981]">
                    {idx + 1}. {info.shortLabel}
                  </span>
                  <p className="mt-0.5 text-xs font-medium text-[#0F172A]">{info.headline}</p>
                </li>
              );
            })}
          </ol>

          {/* Timer & Voice Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-[#0F172A]">Countdown per photo:</span>
              <div
                role="group"
                aria-label="Countdown seconds per picture"
                className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 text-xs"
              >
                {[3, 5, 8].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    aria-pressed={countdownDuration === sec}
                    onClick={() => setCountdownDuration(sec)}
                    className={
                      countdownDuration === sec
                        ? 'rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF]'
                        : 'rounded-md px-2.5 py-1 font-medium text-[#64748B] hover:text-[#0F172A]'
                    }
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              aria-pressed={voiceEnabled}
              onClick={() => setVoiceEnabled((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
            >
              {voiceEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              )}
              {voiceEnabled ? 'Voice & Beeps: ON' : 'Voice & Beeps: OFF'}
            </button>
          </div>

          {cameraError ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
              <button
                type="button"
                onClick={onSwitchToUpload}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-[#FFFFFF] hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Switch to Photo Upload
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              disabled={phase === 'opening'}
              onClick={() => void handleOpenCamera()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-5 py-3 text-sm font-semibold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              {phase === 'opening' ? 'Opening Front Camera...' : 'Open Front Camera'}
            </button>

            <button
              type="button"
              onClick={onSwitchToUpload}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2.5 text-xs font-semibold text-[#64748B] hover:bg-slate-50 hover:text-[#0F172A]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload existing photos instead
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (phase === 'complete') {
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-[#10B981]" aria-hidden="true" />
        <h3 className="mt-2 text-base font-bold text-[#0F172A]">All 4 Views Captured</h3>
        <p className="mt-1 text-xs text-[#64748B]">
          Running on-device MediaPipe pose landmarking and face-blur protection...
        </p>
        <button
          type="button"
          onClick={() => void handleOpenCamera()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Retake All 4 Photos
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="Live guided camera viewport"
      className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#0F172A] shadow-sm"
    >
      {/* Top Progress Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 text-white">
        <div className="flex items-center gap-1.5">
          {GUIDED_CAPTURE_SEQUENCE.map((v, i) => {
            const done = capturedViews.includes(v);
            const active = phase !== 'ready' && i === stepIndex;
            return (
              <span
                key={v}
                className={
                  done
                    ? 'inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-400/40'
                    : active
                      ? 'inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 ring-1 ring-amber-400/50'
                      : 'inline-flex items-center rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-400'
                }
              >
                {i + 1}. {GUIDED_POSE_STEPS[v].shortLabel}
              </span>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleCancelCamera}
          aria-label="Close camera"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Camera Viewport (3:4 mobile portrait aspect) */}
      <div className="relative mx-auto aspect-[3/4] max-h-[68vh] w-full max-w-md overflow-hidden bg-black">
        {/* Mirrored live preview for comfortable self-positioning */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover"
        />

        {/* Subtle Framing Guide Overlay */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-between p-4">
          <div className="w-full rounded-xl bg-slate-950/75 px-4 py-2.5 text-center backdrop-blur-xs">
            {phase === 'ready' ? (
              <>
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Prop Phone Upright · Front Camera
                </p>
                <p className="mt-0.5 text-sm font-bold text-white">
                  Step back until head to feet fit inside the frame
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Step {stepIndex + 1} of 4 · {currentPose.shortLabel}
                </p>
                <p className="mt-0.5 text-base font-bold text-white">{currentPose.headline}</p>
                <p className="mt-0.5 text-xs text-slate-200">{currentPose.instruction}</p>
              </>
            )}
          </div>

          {/* Center Silhouette Box + Big Readable Countdown */}
          <div className="relative flex h-[62%] w-[58%] items-center justify-center rounded-3xl border-2 border-dashed border-white/45">
            {phase === 'countdown' ? (
              <div className="flex flex-col items-center">
                <div
                  data-testid="countdown-value"
                  className="flex h-28 w-28 items-center justify-center rounded-full bg-slate-950/80 text-6xl font-extrabold tabular-nums text-white ring-4 ring-emerald-400"
                >
                  {secondsLeft}
                </div>
                {paused ? (
                  <span className="mt-2 rounded-full bg-amber-500 px-3 py-0.5 text-xs font-bold text-slate-950">
                    Paused
                  </span>
                ) : null}
              </div>
            ) : phase === 'transition' ? (
              <div className="rounded-2xl bg-emerald-600/90 px-4 py-2.5 text-center text-sm font-bold text-white shadow-lg">
                Captured! Next: {currentPose.shortLabel}
              </div>
            ) : (
              <span className="rounded-full bg-slate-950/60 px-3 py-1 text-xs font-medium text-white/90">
                Full body inside box
              </span>
            )}
          </div>

          <div className="h-2" />
        </div>

        {/* Shutter Flash */}
        {shutterFlash ? (
          <div className="pointer-events-none absolute inset-0 bg-white/85 transition-opacity" />
        ) : null}
      </div>

      {/* Bottom Action Bar */}
      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-800 bg-slate-950 px-4 py-4">
        {phase === 'ready' ? (
          <button
            type="button"
            onClick={handleStartSequence}
            className="inline-flex w-full max-w-xs items-center justify-center gap-2 rounded-xl bg-[#10B981] px-6 py-3 text-sm font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            I&apos;m Ready — Start Capture ({countdownDuration}s)
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              {paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleCancelCamera}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </section>
  );
}
