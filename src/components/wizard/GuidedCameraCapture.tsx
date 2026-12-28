'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Compass,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sparkles,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import { interpolate, type Messages } from '../../lib/i18n/locales';
import { detectPoseOnCanvas } from '../../lib/cv/pose-detector';
import {
  evaluateLiveScanFrame,
  evaluatePhoneLevel,
  type LiveScanFeedback,
  type PhoneLevelStatus,
} from '../../lib/posture/live-scan-guide';
import type { NormalizedPoint, ViewType } from '../../lib/posture/types';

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
    instruction: 'Stand naturally facing the camera, feet hip-width apart, arms relaxed.',
    spokenPrompt: 'Step 1, front view. Step back and face the camera squarely.',
  },
  left_side: {
    view: 'left_side',
    shortLabel: 'Left Side',
    headline: 'Turn 90° — Left side',
    instruction: 'Turn 90° to your right so your left side faces the camera. Look straight ahead.',
    spokenPrompt: 'Step 2, left side. Turn 90 degrees so your left side faces the camera.',
  },
  back: {
    view: 'back',
    shortLabel: 'Back',
    headline: 'Turn around — Back view',
    instruction: 'Turn another 90° so your back faces the camera. Keep your head neutral.',
    spokenPrompt: 'Step 3, back view. Turn around so your back faces the camera.',
  },
  right_side: {
    view: 'right_side',
    shortLabel: 'Right Side',
    headline: 'Turn 90° — Right side',
    instruction: 'Turn 90° so your right side faces the camera. Look straight ahead.',
    spokenPrompt: 'Step 4, right side. Turn 90 degrees so your right side faces the camera.',
  },
};

export type ScanMode = 'smart' | 'timer';

export interface GuidedCameraCaptureProps {
  defaultScanMode?: ScanMode;
  defaultCountdownSeconds?: number;
  smartHoldSeconds?: number;
  transitionMs?: number;
  pollIntervalMs?: number;
  onCaptureView: (view: ViewType, file: File) => void | Promise<void>;
  onSequenceComplete: () => void;
  onSwitchToUpload: () => void;
}

type CapturePhase =
  | 'setup'
  | 'opening'
  | 'ready'
  | 'scanning'
  | 'transition'
  | 'review';

interface WakeLockSentinelLike {
  release?: () => Promise<void>;
}

const LIVE_SKELETON_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28] as const;
const LIVE_SKELETON_EDGES: ReadonlyArray<[number, number]> = [
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
];

function getGuideSilhouettePath(view: ViewType): string {
  if (view === 'left_side') {
    // Minimal clean side silhouette facing left (viewBox 0 0 240 480)
    return 'M116 32 C100 32 92 44 92 60 C92 74 98 84 106 88 L106 104 C94 110 88 124 88 144 L88 228 C88 242 94 252 98 264 L96 360 L98 430 L82 442 C78 445 80 452 86 452 L132 452 C138 452 140 444 136 434 L132 360 L138 264 C146 244 148 214 144 188 L142 132 C142 114 134 104 126 102 L126 88 C134 82 138 72 138 58 C138 42 130 32 116 32 Z';
  }
  if (view === 'right_side') {
    // Mirrored side silhouette facing right
    return 'M124 32 C140 32 148 44 148 60 C148 74 142 84 134 88 L134 104 C146 110 152 124 152 144 L152 228 C152 242 146 252 142 264 L144 360 L142 430 L158 442 C162 445 160 452 154 452 L108 452 C102 452 100 444 104 434 L108 360 L102 264 C94 244 92 214 96 188 L98 132 C98 114 106 104 114 102 L114 88 C106 82 102 72 102 58 C102 42 110 32 124 32 Z';
  }
  // Front / Back symmetrical full-body silhouette
  return 'M120 30 C102 30 92 44 92 60 C92 75 100 86 108 90 L108 104 C82 108 66 122 62 146 L52 248 C51 256 58 260 65 256 L78 164 L82 242 L80 436 C80 446 88 452 96 452 L104 452 C110 452 114 446 114 436 L116 286 L124 286 L126 436 C126 446 130 452 136 452 L144 452 C152 452 160 446 160 436 L158 242 L162 164 L175 256 C182 260 189 256 188 248 L178 146 C174 122 158 108 132 104 L132 90 C140 86 148 75 148 60 C148 44 138 30 120 30 Z';
}

function speakText(text: string, enabled: boolean, lang: string): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Progressive enhancement
  }
}

function getLocalizedPhoneLevelGuidance(
  level: PhoneLevelStatus,
  cameraMessages: Messages['camera'],
): string {
  if (!level.hasSensor) {
    return cameraMessages.phoneLevel.noSensor;
  }
  if (!level.pitchOk) {
    return (level.pitchDeg ?? 90) < 90
      ? cameraMessages.phoneLevel.tiltForward
      : cameraMessages.phoneLevel.tiltBack;
  }
  if (!level.rollOk) {
    return cameraMessages.phoneLevel.straightenRoll;
  }
  return cameraMessages.phoneLevel.ready;
}

function getLocalizedLiveCoaching(
  feedback: LiveScanFeedback,
  activeView: ViewType,
  cameraMessages: Messages['camera'],
): { headline: string; spoken: string } {
  if (feedback.status === 'wrong_facing') {
    const pose = cameraMessages.poses[activeView];
    return {
      headline: pose.wrongFacingHeadline,
      spoken: pose.wrongFacingSpoken,
    };
  }

  if (feedback.status === 'center_body') {
    const lower = feedback.headline.toLowerCase();
    if (lower.includes('left')) {
      return cameraMessages.liveCoaching.centerLeft;
    }
    if (lower.includes('right')) {
      return cameraMessages.liveCoaching.centerRight;
    }
    return cameraMessages.liveCoaching.center_body;
  }

  return cameraMessages.liveCoaching[feedback.status];
}

export function GuidedCameraCapture({
  defaultScanMode = 'smart',
  defaultCountdownSeconds = 5,
  smartHoldSeconds = 3,
  transitionMs = 2000,
  pollIntervalMs = 250,
  onCaptureView,
  onSequenceComplete,
  onSwitchToUpload,
}: GuidedCameraCaptureProps) {
  const { messages, speechLang } = useI18n();
  const t = messages.camera;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectInFlightRef = useRef<boolean>(false);
  const prevLandmarksRef = useRef<NormalizedPoint[] | null>(null);
  const missStreakRef = useRef<number>(0);
  const lastSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const previewUrlsRef = useRef<Partial<Record<ViewType, string>>>({});

  const [phase, setPhase] = useState<CapturePhase>('setup');
  const [scanMode, setScanMode] = useState<ScanMode>(defaultScanMode);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [timerSeconds, setTimerSeconds] = useState<number>(defaultCountdownSeconds);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);

  const [stepIndex, setStepIndex] = useState<number>(0);
  const [retakeOnlyView, setRetakeOnlyView] = useState<ViewType | null>(null);
  const [countdownLeft, setCountdownLeft] = useState<number | null>(null);
  const [paused, setPaused] = useState<boolean>(false);
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [capturedViews, setCapturedViews] = useState<ViewType[]>([]);
  const [capturedPreviews, setCapturedPreviews] = useState<Partial<Record<ViewType, string>>>({});
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [phoneLevel, setPhoneLevel] = useState<PhoneLevelStatus>(() =>
    evaluatePhoneLevel(null, null),
  );
  const [liveFeedback, setLiveFeedback] = useState<LiveScanFeedback | null>(null);
  const [liveLandmarks, setLiveLandmarks] = useState<NormalizedPoint[] | null>(null);
  const [trackerState, setTrackerState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  const activeView: ViewType =
    retakeOnlyView ??
    GUIDED_CAPTURE_SEQUENCE[Math.min(stepIndex, GUIDED_CAPTURE_SEQUENCE.length - 1)];
  const activePose = t.poses[activeView];

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {});
        }
      }
    } catch {
      // Optional enhancement
    }
  }, []);

  const playTone = useCallback(
    (freq: number, durationSec: number) => {
      if (!voiceEnabled || typeof window === 'undefined') return;
      try {
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.value = 0.09;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + durationSec);
      } catch {
        // Optional enhancement
      }
    },
    [voiceEnabled],
  );

  const speakThrottled = useCallback(
    (text: string, minGapMs = 3500) => {
      if (!voiceEnabled || !text) return;
      const now = Date.now();
      if (
        lastSpokenRef.current.text === text &&
        now - lastSpokenRef.current.at < minGapMs * 1.5
      ) {
        return;
      }
      if (now - lastSpokenRef.current.at < minGapMs) {
        return;
      }
      lastSpokenRef.current = { text, at: now };
      speakText(text, true, speechLang);
    },
    [speechLang, voiceEnabled],
  );

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current?.release) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const acquireWakeLock = useCallback(() => {
    if (typeof navigator === 'undefined') return;
    const wl = (navigator as unknown as {
      wakeLock?: { request?: (type: 'screen') => Promise<WakeLockSentinelLike> };
    }).wakeLock;
    if (wl?.request) {
      void wl
        .request('screen')
        .then((sentinel) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    clearPendingTimer();
    releaseWakeLock();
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
  }, [clearPendingTimer, releaseWakeLock]);

  // Clean up tracks, wake lock, and blob preview URLs on unmount
  useEffect(() => {
    return () => {
      stopCameraStream();
      for (const url of Object.values(previewUrlsRef.current)) {
        if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
      }
    };
  }, [stopCameraStream]);

  // Attach MediaStream to <video> whenever active viewport mounts
  useEffect(() => {
    if (
      (phase === 'ready' || phase === 'scanning' || phase === 'transition') &&
      videoRef.current &&
      streamRef.current
    ) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        void videoRef.current.play().catch(() => {});
      }
    }
  }, [phase, facingMode]);

  // Listen to DeviceOrientationEvent for live phone leveler
  useEffect(() => {
    if (phase !== 'ready' && phase !== 'scanning') return;
    if (typeof window === 'undefined') return;

    const handleOrientation = (evt: DeviceOrientationEvent) => {
      if (evt.beta !== null || evt.gamma !== null) {
        setPhoneLevel(evaluatePhoneLevel(evt.beta, evt.gamma));
      }
    };

    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [phase]);

  const openCameraStream = useCallback(
    async (
      requestedFacing: 'user' | 'environment',
      targetPhase: 'ready' | 'scanning',
      singleRetakeView: ViewType | null = null,
    ) => {
      setCameraError(null);
      unlockAudio();

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraError(t.setup.cameraUnavailable);
        return;
      }

      // Request iOS 13+ DeviceOrientation permission inside user tap gesture if supported
      if (typeof window !== 'undefined') {
        const DeviceOrient = (window as unknown as {
          DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
        }).DeviceOrientationEvent;
        if (DeviceOrient?.requestPermission) {
          void DeviceOrient.requestPermission().catch(() => {});
        }
      }

      stopCameraStream();
      setPhase('opening');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: requestedFacing,
            width: { ideal: 1080 },
            height: { ideal: 1440 },
          },
        });
        streamRef.current = stream;
        acquireWakeLock();
        setFacingMode(requestedFacing);
        setRetakeOnlyView(singleRetakeView);
        if (!singleRetakeView) {
          setCapturedViews([]);
          setStepIndex(0);
        }
        setPaused(false);
        setLiveFeedback(null);
        setLiveLandmarks(null);
        prevLandmarksRef.current = null;
        missStreakRef.current = 0;

        if (targetPhase === 'scanning') {
          setCountdownLeft(scanMode === 'timer' ? timerSeconds : null);
          const startView = singleRetakeView ?? GUIDED_CAPTURE_SEQUENCE[0];
          speakText(t.poses[startView].spokenPrompt, voiceEnabled, speechLang);
        } else {
          setCountdownLeft(null);
        }
        setPhase(targetPhase);
      } catch (err) {
        setPhase('setup');
        setCameraError(
          err instanceof Error
            ? interpolate(t.setup.cameraAccessError, { message: err.message })
            : t.setup.cameraPermissionError,
        );
      }
    },
    [
      acquireWakeLock,
      scanMode,
      speechLang,
      stopCameraStream,
      t,
      timerSeconds,
      unlockAudio,
      voiceEnabled,
    ],
  );

  const captureCurrentFrame = useCallback(async (view: ViewType): Promise<File | null> => {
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
  }, []);

  const executeShutterCapture = useCallback(async () => {
    const viewToCapture = activeView;
    setShutterFlash(true);
    playTone(1046, 0.14);

    const file = await captureCurrentFrame(viewToCapture);
    setShutterFlash(false);

    if (file) {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const oldUrl = previewUrlsRef.current[viewToCapture];
        if (oldUrl && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(oldUrl);
        }
        const nextUrl = URL.createObjectURL(file);
        previewUrlsRef.current[viewToCapture] = nextUrl;
        setCapturedPreviews((prev) => ({ ...prev, [viewToCapture]: nextUrl }));
      }
      void onCaptureView(viewToCapture, file);
    }

    setCapturedViews((prev) =>
      prev.includes(viewToCapture) ? prev : [...prev, viewToCapture],
    );
    setCountdownLeft(null);
    setLiveFeedback(null);
    prevLandmarksRef.current = null;
    missStreakRef.current = 0;

    // Single-view retake returns directly to 4-photo review
    if (retakeOnlyView) {
      speakText(
        interpolate(t.liveCoaching.viewUpdatedSpoken, {
          view: t.poses[viewToCapture].shortLabel,
        }),
        voiceEnabled,
        speechLang,
      );
      stopCameraStream();
      setRetakeOnlyView(null);
      setPhase('review');
      return;
    }

    const nextIdx = stepIndex + 1;
    if (nextIdx >= GUIDED_CAPTURE_SEQUENCE.length) {
      speakText(t.liveCoaching.allCapturedSpoken, voiceEnabled, speechLang);
      stopCameraStream();
      setPhase('review');
    } else {
      const nextView = GUIDED_CAPTURE_SEQUENCE[nextIdx];
      setStepIndex(nextIdx);
      setPhase('transition');
      speakText(
        interpolate(t.liveCoaching.capturedNextSpoken, {
          prompt: t.poses[nextView].spokenPrompt,
        }),
        voiceEnabled,
        speechLang,
      );
    }
  }, [
    activeView,
    captureCurrentFrame,
    onCaptureView,
    playTone,
    retakeOnlyView,
    speechLang,
    stepIndex,
    stopCameraStream,
    t,
    voiceEnabled,
  ]);

  // Smart Auto Mode: live pose polling loop (runs only during 'scanning' in 'smart' mode)
  useEffect(() => {
    if (phase !== 'scanning' || scanMode !== 'smart' || paused) {
      return;
    }

    let cancelled = false;
    setTrackerState((prev) => (prev === 'ready' ? 'ready' : 'loading'));

    const runLiveCheck = async () => {
      if (cancelled || detectInFlightRef.current) return;
      const video = videoRef.current;
      if (!video) return;

      const vw = video.videoWidth || 720;
      const vh = video.videoHeight || 1280;
      if (vw <= 0 || vh <= 0) return;

      detectInFlightRef.current = true;
      try {
        // Lightweight downscaled frame for smooth mobile FPS
        const targetW = 320;
        const targetH = Math.max(240, Math.round((vh / vw) * targetW));
        if (!scratchCanvasRef.current) {
          scratchCanvasRef.current = document.createElement('canvas');
        }
        const scratch = scratchCanvasRef.current;
        if (scratch.width !== targetW || scratch.height !== targetH) {
          scratch.width = targetW;
          scratch.height = targetH;
        }
        const ctx = scratch.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, targetW, targetH);

        const detection = await detectPoseOnCanvas(scratch);
        if (cancelled) return;

        setTrackerState('ready');
        setLiveLandmarks(detection.landmarks.length >= 33 ? detection.landmarks : null);

        const feedback = evaluateLiveScanFrame({
          expectedView: activeView,
          poseCount: detection.poseCount,
          landmarks: detection.landmarks,
          worldLandmarks: detection.worldLandmarks,
          imageWidth: vw,
          imageHeight: vh,
          prevLandmarks: prevLandmarksRef.current,
        });

        prevLandmarksRef.current =
          detection.landmarks.length >= 33 ? detection.landmarks : null;
        setLiveFeedback(feedback);

        const localizedCoaching = getLocalizedLiveCoaching(feedback, activeView, t);

        if (feedback.isReadyToCount) {
          missStreakRef.current = 0;
          setCountdownLeft((prev) => {
            if (prev === null) {
              speakThrottled(t.liveCoaching.ready.spoken, 2500);
              return smartHoldSeconds;
            }
            return prev;
          });
        } else {
          // Tolerate 1 dropped frame so tiny jitter doesn't abort an active countdown
          missStreakRef.current += 1;
          if (missStreakRef.current >= 2) {
            setCountdownLeft(null);
            speakThrottled(localizedCoaching.spoken, 3800);
          }
        }
      } catch {
        if (!cancelled) {
          setTrackerState('error');
        }
      } finally {
        detectInFlightRef.current = false;
      }
    };

    void runLiveCheck();
    const intervalId = setInterval(() => {
      void runLiveCheck();
    }, pollIntervalMs);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    phase,
    scanMode,
    paused,
    activeView,
    pollIntervalMs,
    smartHoldSeconds,
    speakThrottled,
    t,
  ]);

  // Countdown tick effect (shared by Smart Auto lock-on countdown AND Simple Timer countdown)
  useEffect(() => {
    if (paused) {
      clearPendingTimer();
      return;
    }

    if (phase === 'scanning' && countdownLeft !== null) {
      if (countdownLeft > 0) {
        playTone(countdownLeft === 1 ? 880 : 660, 0.08);
        timerRef.current = setTimeout(() => {
          setCountdownLeft((prev) => (prev === null ? null : prev - 1));
        }, 1000);
        return () => clearPendingTimer();
      }

      // countdownLeft === 0 -> capture!
      void executeShutterCapture();
      return undefined;
    }

    if (phase === 'transition') {
      timerRef.current = setTimeout(() => {
        setPhase('scanning');
        setCountdownLeft(scanMode === 'timer' ? timerSeconds : null);
      }, transitionMs);
      return () => clearPendingTimer();
    }

    return undefined;
  }, [
    phase,
    countdownLeft,
    paused,
    scanMode,
    timerSeconds,
    transitionMs,
    playTone,
    executeShutterCapture,
    clearPendingTimer,
  ]);

  const handleStartScan = () => {
    unlockAudio();
    setPaused(false);
    setLiveFeedback(null);
    prevLandmarksRef.current = null;
    missStreakRef.current = 0;
    setPhase('scanning');

    if (scanMode === 'timer') {
      // Extra 3s walk-back buffer on the very first shot in manual timer mode
      setCountdownLeft(timerSeconds + 3);
      speakText(
        interpolate(t.liveCoaching.startTimerSpoken, {
          prompt: t.poses[activeView].spokenPrompt,
        }),
        voiceEnabled,
        speechLang,
      );
    } else {
      setCountdownLeft(null);
      speakText(
        interpolate(t.liveCoaching.startSmartSpoken, {
          prompt: t.poses[activeView].spokenPrompt,
        }),
        voiceEnabled,
        speechLang,
      );
    }
  };

  const handleSwitchModeInScanner = (nextMode: ScanMode) => {
    setScanMode(nextMode);
    if (phase === 'scanning') {
      setCountdownLeft(nextMode === 'timer' ? timerSeconds : null);
      setLiveFeedback(null);
      missStreakRef.current = 0;
    }
  };

  const handleCancelScanner = () => {
    stopCameraStream();
    setRetakeOnlyView(null);
    setCountdownLeft(null);
    setPaused(false);
    setPhase('setup');
  };

  const handleFinishReview = () => {
    stopCameraStream();
    setPhase('setup');
    onSequenceComplete();
  };

  // --- SETUP CARD (embedded cleanly inside Step 1) ---
  if (phase === 'setup' || phase === 'opening') {
    return (
      <section
        aria-label={t.setup.sectionAria}
        className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#10B981] ring-1 ring-inset ring-emerald-200">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-[#0F172A]">{t.setup.title}</h2>
              <p className="mt-0.5 text-sm text-[#64748B]">{t.setup.description}</p>
            </div>
          </div>

          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {GUIDED_CAPTURE_SEQUENCE.map((view, idx) => {
              const info = t.poses[view];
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

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#0F172A]">
                {t.setup.captureModeLabel}
              </span>
              <div
                role="group"
                aria-label={t.setup.scanTriggerModeAria}
                className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 text-xs"
              >
                <button
                  type="button"
                  aria-pressed={scanMode === 'smart'}
                  onClick={() => setScanMode('smart')}
                  className={
                    scanMode === 'smart'
                      ? 'inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF]'
                      : 'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-[#64748B] hover:text-[#0F172A]'
                  }
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {t.setup.smartAutoDetect}
                </button>
                <button
                  type="button"
                  aria-pressed={scanMode === 'timer'}
                  onClick={() => setScanMode('timer')}
                  className={
                    scanMode === 'timer'
                      ? 'inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF]'
                      : 'inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium text-[#64748B] hover:text-[#0F172A]'
                  }
                >
                  <Timer className="h-3 w-3" aria-hidden="true" />
                  {interpolate(t.setup.simpleTimerWithSec, { seconds: timerSeconds })}
                </button>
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
              {voiceEnabled ? t.setup.voiceCoachOn : t.setup.voiceCoachOff}
            </button>
          </div>

          {scanMode === 'timer' ? (
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-semibold text-[#64748B]">{t.setup.secondsPerPhoto}</span>
              {[3, 5, 8].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={timerSeconds === sec}
                  onClick={() => setTimerSeconds(sec)}
                  className={
                    timerSeconds === sec
                      ? 'rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF]'
                      : 'rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-medium text-[#64748B]'
                  }
                >
                  {interpolate(t.setup.secondsUnit, { seconds: sec })}
                </button>
              ))}
            </div>
          ) : null}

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
                {t.setup.switchToUpload}
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              disabled={phase === 'opening'}
              onClick={() => void openCameraStream('user', 'ready', null)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-6 py-3.5 text-sm font-bold text-[#FFFFFF] shadow-xs transition-colors hover:bg-slate-800 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              {phase === 'opening' ? t.setup.openingCamera : t.setup.startScan}
            </button>

            <button
              type="button"
              onClick={onSwitchToUpload}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2.5 text-xs font-semibold text-[#64748B] hover:bg-slate-50 hover:text-[#0F172A]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {t.setup.uploadInstead}
            </button>
          </div>
        </div>
      </section>
    );
  }

  // --- FULL-SCREEN 4-PHOTO REVIEW SHEET (tap any single shot to retake!) ---
  if (phase === 'review') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.review.dialogAria}
        className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col bg-[#0F172A] text-white"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              {t.review.scanComplete}
            </p>
            <h2 className="text-base font-bold">{t.review.title}</h2>
          </div>
          <button
            type="button"
            onClick={handleCancelScanner}
            aria-label={t.controls.closeScannerAria}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="mx-auto grid max-w-lg grid-cols-2 gap-3">
            {GUIDED_CAPTURE_SEQUENCE.map((view) => {
              const url = capturedPreviews[view];
              const info = t.poses[view];
              return (
                <div
                  key={view}
                  className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900"
                >
                  <div className="relative aspect-[3/4] w-full bg-slate-950">
                    {url ? (
                      <img
                        src={url}
                        alt={interpolate(t.review.previewAlt, { view: info.shortLabel })}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-slate-500">
                        {t.review.capturedFallback}
                      </div>
                    )}
                    <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      {info.shortLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openCameraStream(facingMode, 'scanning', view)}
                    className="flex w-full items-center justify-center gap-1.5 border-t border-slate-800 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {interpolate(t.review.retakeView, { view: info.shortLabel })}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-800 bg-slate-950 p-4 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={handleFinishReview}
            className="inline-flex w-full max-w-md items-center justify-center gap-2 rounded-xl bg-[#10B981] px-6 py-3.5 text-sm font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
          >
            {t.review.continueToAnalysis}
            <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  // --- FULL-SCREEN IMMERSIVE CAMERA SCANNER (100dvh, readable from 2-3 meters!) ---
  const isAligned = scanMode === 'smart' && liveFeedback?.isReadyToCount === true;
  const localizedLiveCoaching = liveFeedback
    ? getLocalizedLiveCoaching(liveFeedback, activeView, t)
    : null;
  const localizedPhoneGuidance = getLocalizedPhoneLevelGuidance(phoneLevel, t);
  const ringProgress =
    countdownLeft !== null
      ? Math.max(
          0,
          Math.min(
            1,
            countdownLeft / Math.max(1, scanMode === 'smart' ? smartHoldSeconds : timerSeconds),
          ),
        )
      : 0;
  const ringCircumference = 2 * Math.PI * 54;
  const silhouetteStroke = isAligned
    ? '#34D399'
    : phase === 'scanning' && liveFeedback && liveFeedback.status !== 'no_person'
      ? '#FBBF24'
      : 'rgba(255,255,255,0.65)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.controls.viewportAria}
      className="fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-black text-white select-none"
    >
      {/* Full-bleed camera feed + silhouette/skeleton overlay explicitly dir="ltr" */}
      <div dir="ltr" className="pointer-events-none absolute inset-0">
        <video
          ref={videoRef}
          dir="ltr"
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-cover ${
            facingMode === 'user' ? '-scale-x-100' : ''
          }`}
        />

        {/* Full-body anatomical silhouette & live joint feedback SVG */}
        <svg
          viewBox="0 0 240 480"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full p-14"
        >
          <path
            d={getGuideSilhouettePath(activeView)}
            fill={isAligned ? 'rgba(16, 185, 129, 0.14)' : 'rgba(15, 23, 42, 0.08)'}
            stroke={silhouetteStroke}
            strokeWidth={isAligned ? 3 : 2}
            strokeDasharray={isAligned ? undefined : '8 6'}
          />
        </svg>

        {/* Live detected pose skeleton dots (subtle visual lock-on confirmation from across the room) */}
        {phase === 'scanning' && scanMode === 'smart' && liveLandmarks ? (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {LIVE_SKELETON_EDGES.map(([a, b]) => {
              const pA = liveLandmarks[a];
              const pB = liveLandmarks[b];
              const x1 = (facingMode === 'user' ? 1 - pA.x : pA.x) * 100;
              const x2 = (facingMode === 'user' ? 1 - pB.x : pB.x) * 100;
              return (
                <line
                  key={`${a}-${b}`}
                  x1={x1}
                  y1={pA.y * 100}
                  x2={x2}
                  y2={pB.y * 100}
                  stroke={isAligned ? '#34D399' : '#FACC15'}
                  strokeWidth={0.5}
                  strokeOpacity={0.85}
                />
              );
            })}
            {LIVE_SKELETON_JOINTS.map((idx) => {
              const pt = liveLandmarks[idx];
              const cx = (facingMode === 'user' ? 1 - pt.x : pt.x) * 100;
              return (
                <circle
                  key={idx}
                  cx={cx}
                  cy={pt.y * 100}
                  r={0.95}
                  fill={isAligned ? '#34D399' : '#FACC15'}
                />
              );
            })}
          </svg>
        ) : null}
      </div>

      {/* Top HUD Bar */}
      <div className="relative z-10 flex flex-col gap-2 bg-gradient-to-b from-black/80 via-black/50 to-transparent px-4 pb-6 pt-3">
        <div className="flex items-center justify-between gap-2">
          {/* 4-step progress strip */}
          <div className="flex flex-wrap items-center gap-1">
            {GUIDED_CAPTURE_SEQUENCE.map((v, i) => {
              const done = capturedViews.includes(v);
              const active = phase !== 'ready' && v === activeView;
              return (
                <span
                  key={v}
                  className={
                    done
                      ? 'rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-400/50'
                      : active
                        ? 'rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-950'
                        : 'rounded-full bg-black/50 px-2.5 py-0.5 text-[11px] font-medium text-slate-300'
                  }
                >
                  {i + 1}. {t.poses[v].shortLabel}
                </span>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              aria-label={voiceEnabled ? t.controls.muteVoiceAria : t.controls.enableVoiceAria}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-xs hover:bg-black/80"
            >
              {voiceEnabled ? (
                <Volume2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                void openCameraStream(
                  facingMode === 'user' ? 'environment' : 'user',
                  phase === 'ready' ? 'ready' : 'scanning',
                  retakeOnlyView,
                )
              }
              aria-label={t.controls.switchCameraAria}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-xs hover:bg-black/80"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleCancelScanner}
              aria-label={t.controls.closeCameraAria}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-xs hover:bg-black/80"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* High-Contrast Distance-Readable Coaching Banner */}
        <div
          className={`mx-auto w-full max-w-md rounded-2xl px-4 py-3 text-center backdrop-blur-md transition-colors ${
            isAligned
              ? 'bg-emerald-600/90 text-white ring-2 ring-emerald-300'
              : 'bg-slate-950/75 text-white ring-1 ring-white/15'
          }`}
        >
          {phase === 'ready' ? (
            <>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                {interpolate(t.phoneLevel.propHeader, {
                  camera:
                    facingMode === 'user' ? t.phoneLevel.frontCamera : t.phoneLevel.rearCamera,
                })}
              </p>
              <p className="mt-0.5 text-lg font-extrabold leading-tight">
                {localizedPhoneGuidance}
              </p>
              {phoneLevel.hasSensor ? (
                <div
                  data-testid="phone-level-indicator"
                  className="mt-1.5 inline-flex items-center gap-2 rounded-full bg-black/40 px-3 py-0.5 text-xs font-semibold"
                >
                  <Compass
                    className={`h-3.5 w-3.5 ${
                      phoneLevel.isLevel ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {interpolate(t.phoneLevel.readout, {
                      pitch: phoneLevel.pitchDeg ?? 0,
                      roll: phoneLevel.rollDeg ?? 0,
                    })}
                  </span>
                </div>
              ) : null}
            </>
          ) : phase === 'transition' ? (
            <>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                {interpolate(t.controls.capturedNextStep, { step: stepIndex + 1 })}
              </p>
              <p className="mt-0.5 text-xl font-extrabold leading-tight">
                {activePose.headline}
              </p>
            </>
          ) : (
            <>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                {retakeOnlyView
                  ? interpolate(t.controls.retakingView, { view: activePose.shortLabel })
                  : interpolate(t.controls.stepOfTotal, {
                      step: stepIndex + 1,
                      view: activePose.shortLabel,
                    })}
              </p>
              <p
                data-testid="live-coaching-headline"
                className="mt-0.5 text-xl font-extrabold leading-tight"
              >
                {scanMode === 'smart' && localizedLiveCoaching
                  ? localizedLiveCoaching.headline
                  : activePose.headline}
              </p>
              {scanMode === 'smart' && trackerState === 'loading' ? (
                <p className="mt-1 text-xs text-slate-300">{t.controls.trackerLoading}</p>
              ) : scanMode === 'smart' && trackerState === 'error' ? (
                <p className="mt-1 text-xs text-amber-300">{t.controls.trackerError}</p>
              ) : null}
            </>
          )}
        </div>
      </div>

      {/* Center Giant Countdown Ring (readable from 3 meters away) */}
      <div className="pointer-events-none relative z-10 flex flex-1 items-center justify-center">
        {phase === 'scanning' && countdownLeft !== null ? (
          <div className="relative flex h-36 w-36 items-center justify-center rounded-full bg-black/70 backdrop-blur-xs">
            <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90">
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="7"
              />
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="#34D399"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringCircumference * (1 - ringProgress)}
                className="transition-all duration-300"
              />
            </svg>
            <span
              data-testid="countdown-value"
              className="text-7xl font-black tabular-nums text-white"
            >
              {countdownLeft}
            </span>
          </div>
        ) : phase === 'transition' ? (
          <div className="rounded-2xl bg-emerald-600/95 px-6 py-4 text-center shadow-xl">
            <CheckCircle2 className="mx-auto h-8 w-8 text-white" aria-hidden="true" />
            <p className="mt-1 text-lg font-extrabold text-white">{t.controls.capturedBadge}</p>
          </div>
        ) : null}
      </div>

      {/* Bottom Controls */}
      <div className="relative z-10 flex flex-col items-center gap-3 bg-gradient-to-t from-black/90 via-black/70 to-transparent px-4 pb-6 pt-6">
        {/* Live Mode Switcher (Smart Auto vs Simple Timer) */}
        <div
          role="group"
          aria-label={t.controls.modeToggleAria}
          className="inline-flex rounded-full bg-slate-900/90 p-1 text-xs ring-1 ring-white/15"
        >
          <button
            type="button"
            aria-pressed={scanMode === 'smart'}
            onClick={() => handleSwitchModeInScanner('smart')}
            className={
              scanMode === 'smart'
                ? 'inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 font-bold text-slate-950'
                : 'inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold text-slate-300'
            }
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            {t.controls.smartAutoShort}
          </button>
          <button
            type="button"
            aria-pressed={scanMode === 'timer'}
            onClick={() => handleSwitchModeInScanner('timer')}
            className={
              scanMode === 'timer'
                ? 'inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 font-bold text-slate-950'
                : 'inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold text-slate-300'
            }
          >
            <Timer className="h-3 w-3" aria-hidden="true" />
            {t.controls.simpleTimerShort}
          </button>
        </div>

        {phase === 'ready' ? (
          <button
            type="button"
            onClick={handleStartScan}
            className="inline-flex w-full max-w-sm items-center justify-center gap-2 rounded-2xl bg-[#10B981] px-6 py-4 text-base font-extrabold text-slate-950 shadow-lg hover:bg-emerald-400"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
            {t.controls.readyStartButton}
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800/90 px-4 py-2.5 text-xs font-bold text-white ring-1 ring-white/15 hover:bg-slate-700"
            >
              {paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.controls.resume}
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.controls.pause}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void executeShutterCapture()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-slate-200"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              {t.controls.snapNow}
            </button>
            <button
              type="button"
              onClick={handleCancelScanner}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900/90 px-4 py-2.5 text-xs font-semibold text-slate-300 ring-1 ring-white/15 hover:bg-slate-800"
            >
              {t.controls.cancel}
            </button>
          </div>
        )}
      </div>

      {/* White Shutter Flash */}
      {shutterFlash ? (
        <div className="pointer-events-none absolute inset-0 z-20 bg-white/85" />
      ) : null}
    </div>
  );
}
