import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { NormalizedPoint, WorldPoint } from '../posture/types';

export interface PoseDetectionOutput {
  poseCount: number;
  landmarks: NormalizedPoint[];
  worldLandmarks: WorldPoint[];
  delegateUsed: 'GPU' | 'CPU';
  modelVariantUsed: 'heavy' | 'full' | 'custom';
}

const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm';
const HEAVY_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';
const FULL_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

interface LandmarkerEntry {
  landmarker: PoseLandmarker;
  delegateUsed: 'GPU' | 'CPU';
  modelVariantUsed: 'heavy' | 'full' | 'custom';
  cacheKey: string;
}

interface ModelCandidate {
  variant: 'heavy' | 'full' | 'custom';
  modelAssetPath: string;
  delegate: 'GPU' | 'CPU';
}

let activeEntry: LandmarkerEntry | null = null;
let initPromise: Promise<LandmarkerEntry> | null = null;
let initCacheKey: string | null = null;
let singletonEpoch = 0;

function closeLandmarkerSafely(landmarker: PoseLandmarker | null | undefined): void {
  if (landmarker && typeof landmarker.close === 'function') {
    try {
      landmarker.close();
    } catch {
      // Ignore cleanup errors during disposal
    }
  }
}

function buildCandidates(customModelUrl?: string): ModelCandidate[] {
  if (customModelUrl) {
    return [
      { variant: 'custom', modelAssetPath: customModelUrl, delegate: 'GPU' },
      { variant: 'custom', modelAssetPath: customModelUrl, delegate: 'CPU' },
    ];
  }

  return [
    { variant: 'heavy', modelAssetPath: HEAVY_MODEL_URL, delegate: 'GPU' },
    { variant: 'heavy', modelAssetPath: HEAVY_MODEL_URL, delegate: 'CPU' },
    { variant: 'full', modelAssetPath: FULL_MODEL_URL, delegate: 'GPU' },
    { variant: 'full', modelAssetPath: FULL_MODEL_URL, delegate: 'CPU' },
  ];
}

async function createLandmarkerEntry(
  cacheKey: string,
  customModelUrl: string | undefined,
  epoch: number,
): Promise<LandmarkerEntry> {
  const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
  const candidates = buildCandidates(customModelUrl);
  let lastError: unknown = null;

  for (const candidate of candidates) {
    try {
      const landmarker = await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: candidate.modelAssetPath,
          delegate: candidate.delegate,
        },
        runningMode: 'IMAGE',
        numPoses: 2,
      });

      if (epoch !== singletonEpoch) {
        closeLandmarkerSafely(landmarker);
        throw new Error('Pose detector was disposed during initialization');
      }

      const entry: LandmarkerEntry = {
        landmarker,
        delegateUsed: candidate.delegate,
        modelVariantUsed: candidate.variant,
        cacheKey,
      };
      activeEntry = entry;
      return entry;
    } catch (err) {
      if (epoch !== singletonEpoch) {
        throw err;
      }
      lastError = err;
    }
  }

  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`Failed to initialize MediaPipe PoseLandmarker: ${reason}`);
}

async function getOrCreateLandmarker(customModelUrl?: string): Promise<LandmarkerEntry> {
  const cacheKey = customModelUrl ?? '__default__';

  if (activeEntry && activeEntry.cacheKey === cacheKey) {
    return activeEntry;
  }

  if (initPromise && initCacheKey === cacheKey) {
    return initPromise;
  }

  if (activeEntry || initPromise) {
    disposePoseDetector();
  }

  const epoch = singletonEpoch;
  initCacheKey = cacheKey;
  const promise = createLandmarkerEntry(cacheKey, customModelUrl, epoch).catch((err) => {
    if (epoch === singletonEpoch) {
      initPromise = null;
      initCacheKey = null;
    }
    throw err;
  });

  initPromise = promise;
  return promise;
}

export async function detectPoseOnCanvas(
  canvas: HTMLCanvasElement,
  opts?: { modelUrl?: string },
): Promise<PoseDetectionOutput> {
  const customModelUrl =
    opts?.modelUrl?.trim() || process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL?.trim() || undefined;

  const entry = await getOrCreateLandmarker(customModelUrl);
  const result = entry.landmarker.detect(canvas);

  try {
    const poses = result.landmarks ?? [];
    const worldPoses = result.worldLandmarks ?? [];

    const landmarks: NormalizedPoint[] = (poses[0] ?? []).map((pt) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      ...(pt.visibility !== undefined ? { visibility: pt.visibility } : {}),
    }));

    const worldLandmarks: WorldPoint[] = (worldPoses[0] ?? []).map((pt) => ({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      ...(pt.visibility !== undefined ? { visibility: pt.visibility } : {}),
    }));

    return {
      poseCount: poses.length,
      landmarks,
      worldLandmarks,
      delegateUsed: entry.delegateUsed,
      modelVariantUsed: entry.modelVariantUsed,
    };
  } finally {
    if (typeof result.close === 'function') {
      result.close();
    }
  }
}

export function disposePoseDetector(): void {
  singletonEpoch += 1;
  closeLandmarkerSafely(activeEntry?.landmarker);
  activeEntry = null;
  initPromise = null;
  initCacheKey = null;
}

export function resetPoseLandmarkerForTests(): void {
  disposePoseDetector();
}
