// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { makeSyntheticView } from '../../../lib/posture/__tests__/fixtures';
import type { ViewType } from '../../../lib/posture/types';

const detectPoseOnCanvasMock = vi.fn();

vi.mock('../../../lib/cv/pose-detector', () => ({
  detectPoseOnCanvas: (...args: unknown[]) => detectPoseOnCanvasMock(...args),
}));

import {
  GuidedCameraCapture,
  GUIDED_CAPTURE_SEQUENCE,
} from '../GuidedCameraCapture';

function createMockStream() {
  const stop = vi.fn();
  const track = { stop, kind: 'video' } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stop };
}

function detectionForView(view: ViewType) {
  const v = makeSyntheticView(view);
  return {
    poseCount: 1,
    landmarks: v.autoLandmarks,
    worldLandmarks: v.worldLandmarks,
    delegateUsed: 'GPU' as const,
    modelVariantUsed: 'heavy' as const,
  };
}

describe('GuidedCameraCapture (Postureletics-style automatic phone scanner)', () => {
  const originalMediaDevices = navigator.mediaDevices;
  let getUserMediaMock: ReturnType<typeof vi.fn>;
  let mockStream: ReturnType<typeof createMockStream>;

  beforeEach(() => {
    vi.useFakeTimers();
    detectPoseOnCanvasMock.mockReset();
    mockStream = createMockStream();
    getUserMediaMock = vi.fn().mockResolvedValue(mockStream.stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
      },
    });

    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
      configurable: true,
      get: () => 720,
    });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
      configurable: true,
      get: () => 1280,
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['fake-jpeg'], { type: 'image/jpeg' }));
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: originalMediaDevices,
    });
  });

  it('uses the natural 90-degree turn order: front -> left_side -> back -> right_side', () => {
    expect(GUIDED_CAPTURE_SEQUENCE).toEqual(['front', 'left_side', 'back', 'right_side']);
  });

  it('waits in Smart Auto mode until full body is aligned, auto-captures all 4 views, and supports single-view retake', async () => {
    // Start with empty room (no person), then align each view in turn
    let activeMockPose: ReturnType<typeof detectionForView> | { poseCount: 0; landmarks: []; worldLandmarks: []; delegateUsed: 'GPU'; modelVariantUsed: 'heavy' } = {
      poseCount: 0,
      landmarks: [],
      worldLandmarks: [],
      delegateUsed: 'GPU',
      modelVariantUsed: 'heavy',
    };
    detectPoseOnCanvasMock.mockImplementation(async () => activeMockPose);

    const captured: Array<{ view: ViewType; file: File }> = [];
    const onCaptureView = vi.fn((view: ViewType, file: File) => {
      captured.push({ view, file });
    });
    const onSequenceComplete = vi.fn();

    render(
      <GuidedCameraCapture
        defaultScanMode="smart"
        smartHoldSeconds={2}
        transitionMs={1000}
        pollIntervalMs={200}
        onCaptureView={onCaptureView}
        onSequenceComplete={onSequenceComplete}
        onSwitchToUpload={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { name: /automatic hands-free phone scan/i }),
    ).toBeInTheDocument();

    // Open full-screen front-camera scanner
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /start automatic phone scan/i }));
    });

    expect(getUserMediaMock).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: false,
        video: expect.objectContaining({ facingMode: 'user' }),
      }),
    );

    // Full-screen scanner dialog is open
    expect(screen.getByRole('dialog', { name: /live guided camera viewport/i })).toBeInTheDocument();

    // Start Auto-Scan
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /i'm ready/i }));
    });

    // While nobody is in frame, countdown does NOT start and coaching says "Step into the frame"
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByTestId('live-coaching-headline')).toHaveTextContent(/step into the frame/i);
    expect(screen.queryByTestId('countdown-value')).not.toBeInTheDocument();

    const tickSeconds = async (n: number) => {
      for (let i = 0; i < n; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
    };

    // 1. Align Front -> countdown starts (2 -> 1 -> 0 -> capture)
    activeMockPose = detectionForView('front');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByTestId('countdown-value')).toHaveTextContent('2');
    await tickSeconds(2);
    expect(captured.map((c) => c.view)).toEqual(['front']);

    // 2. Transition -> Align Left Side
    activeMockPose = detectionForView('left_side');
    await tickSeconds(1); // finish transition
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(screen.getByTestId('countdown-value')).toHaveTextContent('2');
    await tickSeconds(2);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side']);

    // 3. Transition -> Align Back
    activeMockPose = detectionForView('back');
    await tickSeconds(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await tickSeconds(2);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side', 'back']);

    // 4. Transition -> Align Right Side
    activeMockPose = detectionForView('right_side');
    await tickSeconds(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await tickSeconds(2);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side', 'back', 'right_side']);

    // Lands in full-screen 4-photo review sheet and stops camera
    expect(mockStream.stop).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: /review captured posture photos/i })).toBeInTheDocument();

    // Tap Retake Left Side -> recaptures ONLY left_side and returns to review
    activeMockPose = detectionForView('left_side');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /retake left side/i }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    await tickSeconds(2);
    expect(captured.map((c) => c.view)).toEqual([
      'front',
      'left_side',
      'back',
      'right_side',
      'left_side',
    ]);
    expect(screen.getByRole('dialog', { name: /review captured posture photos/i })).toBeInTheDocument();

    // Tap Continue to Analysis -> calls onSequenceComplete
    fireEvent.click(screen.getByRole('button', { name: /continue to analysis/i }));
    expect(onSequenceComplete).toHaveBeenCalledTimes(1);
  });

  it('shows a clear fallback and switch-to-upload action when camera permission is denied', async () => {
    getUserMediaMock.mockRejectedValueOnce(new Error('Permission denied'));
    const onSwitchToUpload = vi.fn();

    render(
      <GuidedCameraCapture
        onCaptureView={vi.fn()}
        onSequenceComplete={vi.fn()}
        onSwitchToUpload={onSwitchToUpload}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /start automatic phone scan/i }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/permission denied/i);

    fireEvent.click(screen.getByRole('button', { name: /switch to photo upload/i }));
    expect(onSwitchToUpload).toHaveBeenCalledTimes(1);
  });
});
