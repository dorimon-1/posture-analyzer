import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  detectPoseOnCanvas,
  disposePoseDetector,
  resetPoseLandmarkerForTests,
} from '../pose-detector';

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn().mockResolvedValue('wasm-fileset') },
  PoseLandmarker: { createFromOptions: vi.fn() },
}));

function make33Landmarks(offset = 0) {
  return Array.from({ length: 33 }, (_, i) => ({
    x: 0.5 + offset + i * 0.001,
    y: 0.5 + i * 0.001,
    z: 0,
    visibility: 0.9,
  }));
}

describe('pose-detector', () => {
  const originalEnvUrl = process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL;
    resetPoseLandmarkerForTests();
    vi.clearAllMocks();
  });

  afterEach(() => {
    resetPoseLandmarkerForTests();
    if (originalEnvUrl === undefined) {
      delete process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL;
    } else {
      process.env.NEXT_PUBLIC_MEDIAPIPE_MODEL_URL = originalEnvUrl;
    }
  });

  it('falls back from GPU delegate to CPU delegate automatically and uses runningMode: IMAGE', async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [make33Landmarks()],
      worldLandmarks: [make33Landmarks()],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('WebGL unavailable'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.delegateUsed).toBe('CPU');
    expect(out.modelVariantUsed).toBe('heavy');
    expect(out.poseCount).toBe(1);
    expect(out.landmarks).toHaveLength(33);
    expect(out.worldLandmarks).toHaveLength(33);
    expect(FilesetResolver.forVisionTasks).toHaveBeenCalledWith('/mediapipe/wasm');
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledWith(
      'wasm-fileset',
      expect.objectContaining({ runningMode: 'IMAGE', numPoses: 2 }),
    );
    const firstCall = vi.mocked(PoseLandmarker.createFromOptions).mock.calls[0][1] as {
      baseOptions: { delegate: string; modelAssetPath: string };
    };
    const secondCall = vi.mocked(PoseLandmarker.createFromOptions).mock.calls[1][1] as {
      baseOptions: { delegate: string; modelAssetPath: string };
    };
    expect(firstCall.baseOptions.delegate).toBe('GPU');
    expect(firstCall.baseOptions.modelAssetPath).toContain('pose_landmarker_heavy.task');
    expect(secondCall.baseOptions.delegate).toBe('CPU');
    expect(secondCall.baseOptions.modelAssetPath).toContain('pose_landmarker_heavy.task');
  });

  it('falls back from pose_landmarker_heavy.task to pose_landmarker_full.task (never lite) if heavy fails on both delegates', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [make33Landmarks()],
      worldLandmarks: [make33Landmarks()],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('heavy GPU fail'))
      .mockRejectedValueOnce(new Error('heavy CPU fail'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.modelVariantUsed).toBe('full');
    expect(out.delegateUsed).toBe('GPU');
    const thirdCall = vi.mocked(PoseLandmarker.createFromOptions).mock.calls[2][1] as {
      baseOptions: { modelAssetPath: string; delegate: string };
    };
    expect(thirdCall.baseOptions.modelAssetPath).toContain('pose_landmarker_full.task');
    expect(thirdCall.baseOptions.modelAssetPath).not.toContain('lite');
  });

  it('falls back to full CPU when heavy GPU/CPU and full GPU all fail, and never attempts lite', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [make33Landmarks()],
      worldLandmarks: [make33Landmarks()],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('heavy GPU fail'))
      .mockRejectedValueOnce(new Error('heavy CPU fail'))
      .mockRejectedValueOnce(new Error('full GPU fail'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.modelVariantUsed).toBe('full');
    expect(out.delegateUsed).toBe('CPU');
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(4);
    for (const [, options] of vi.mocked(PoseLandmarker.createFromOptions).mock.calls) {
      const opts = options as { baseOptions: { modelAssetPath: string } };
      expect(opts.baseOptions.modelAssetPath).not.toContain('lite');
    }
  });

  it('reuses the PoseLandmarker singleton across detections and disposes cleanly via disposePoseDetector()', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const close = vi.fn();
    const detect = vi.fn().mockReturnValue({
      landmarks: [make33Landmarks()],
      worldLandmarks: [make33Landmarks()],
    });
    vi.mocked(PoseLandmarker.createFromOptions).mockResolvedValue({ detect, close } as never);

    await detectPoseOnCanvas({} as HTMLCanvasElement);
    await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(1);
    expect(detect).toHaveBeenCalledTimes(2);

    disposePoseDetector();
    expect(close).toHaveBeenCalledTimes(1);

    await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(2);
  });

  it('uses custom modelUrl (GPU -> CPU fallback) when provided via opts or NEXT_PUBLIC_MEDIAPIPE_MODEL_URL', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({
      landmarks: [make33Landmarks(), make33Landmarks(0.1)],
      worldLandmarks: [make33Landmarks(), make33Landmarks(0.1)],
    });
    vi.mocked(PoseLandmarker.createFromOptions)
      .mockRejectedValueOnce(new Error('custom GPU fail'))
      .mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement, {
      modelUrl: 'https://cdn.example.com/custom-pose.task',
    });
    expect(out.modelVariantUsed).toBe('custom');
    expect(out.delegateUsed).toBe('CPU');
    expect(out.poseCount).toBe(2);
    expect(PoseLandmarker.createFromOptions).toHaveBeenCalledTimes(2);
    const call0 = vi.mocked(PoseLandmarker.createFromOptions).mock.calls[0][1] as {
      baseOptions: { modelAssetPath: string; delegate: string };
    };
    expect(call0.baseOptions.modelAssetPath).toBe('https://cdn.example.com/custom-pose.task');
    expect(call0.baseOptions.delegate).toBe('GPU');
  });

  it('returns poseCount 0 and empty arrays when no pose is detected', async () => {
    const { PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const detect = vi.fn().mockReturnValue({ landmarks: [], worldLandmarks: [] });
    vi.mocked(PoseLandmarker.createFromOptions).mockResolvedValueOnce({ detect } as never);

    const out = await detectPoseOnCanvas({} as HTMLCanvasElement);
    expect(out.poseCount).toBe(0);
    expect(out.landmarks).toEqual([]);
    expect(out.worldLandmarks).toEqual([]);
  });
});
