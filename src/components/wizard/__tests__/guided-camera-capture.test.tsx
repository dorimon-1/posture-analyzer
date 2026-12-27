// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  GuidedCameraCapture,
  GUIDED_CAPTURE_SEQUENCE,
} from '../GuidedCameraCapture';
import type { ViewType } from '../../../lib/posture/types';

function createMockStream() {
  const stop = vi.fn();
  const track = { stop, kind: 'video' } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stop };
}

describe('GuidedCameraCapture (phone front-camera hands-free flow)', () => {
  const originalMediaDevices = navigator.mediaDevices;
  let getUserMediaMock: ReturnType<typeof vi.fn>;
  let mockStream: ReturnType<typeof createMockStream>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockStream = createMockStream();
    getUserMediaMock = vi.fn().mockResolvedValue(mockStream.stream);

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
      },
    });

    // Stub HTMLMediaElement.play and video dimensions for jsdom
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

    // Stub canvas 2d context & toBlob for frame capture
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['fake-jpeg'], { type: 'image/jpeg' }));
    });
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

  it('opens the front-facing camera (facingMode: user) and captures all 4 poses with a countdown for each', async () => {
    const captured: Array<{ view: ViewType; file: File }> = [];
    const onCaptureView = vi.fn((view: ViewType, file: File) => {
      captured.push({ view, file });
    });
    const onSequenceComplete = vi.fn();
    const onSwitchToUpload = vi.fn();

    render(
      <GuidedCameraCapture
        defaultCountdownSeconds={3}
        transitionMs={1000}
        onCaptureView={onCaptureView}
        onSequenceComplete={onSequenceComplete}
        onSwitchToUpload={onSwitchToUpload}
      />,
    );

    // Setup step explains placing phone upright using front-facing camera
    expect(
      screen.getByRole('heading', { name: /hands-free front camera capture/i }),
    ).toBeInTheDocument();

    // Open front camera
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /open front camera/i }));
    });

    expect(getUserMediaMock).toHaveBeenCalledWith(
      expect.objectContaining({
        audio: false,
        video: expect.objectContaining({
          facingMode: 'user',
        }),
      }),
    );

    // Ready state shows Start button
    const readyBtn = screen.getByRole('button', { name: /i'm ready/i });
    expect(readyBtn).toBeInTheDocument();

    // Start guided countdown sequence
    await act(async () => {
      fireEvent.click(readyBtn);
    });

    // Step 1/4: Front with 3-second countdown
    expect(screen.getByText(/step 1 of 4/i)).toBeInTheDocument();
    expect(screen.getByTestId('countdown-value')).toHaveTextContent('3');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByTestId('countdown-value')).toHaveTextContent('2');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByTestId('countdown-value')).toHaveTextContent('1');

    // Final tick captures Front
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(captured.map((c) => c.view)).toEqual(['front']);
    expect(captured[0].file.type).toBe('image/jpeg');

    const tickSeconds = async (n: number) => {
      for (let i = 0; i < n; i += 1) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1000);
        });
      }
    };

    // Transition -> Left Side (Step 2 of 4) + 3s countdown
    await tickSeconds(1);
    expect(screen.getByText(/step 2 of 4/i)).toBeInTheDocument();
    await tickSeconds(3);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side']);

    // Transition -> Back (Step 3 of 4) + 3s countdown
    await tickSeconds(1);
    expect(screen.getByText(/step 3 of 4/i)).toBeInTheDocument();
    await tickSeconds(3);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side', 'back']);

    // Transition -> Right Side (Step 4 of 4) + 3s countdown
    await tickSeconds(1);
    expect(screen.getByText(/step 4 of 4/i)).toBeInTheDocument();
    await tickSeconds(3);
    expect(captured.map((c) => c.view)).toEqual(['front', 'left_side', 'back', 'right_side']);

    // Completes sequence and releases camera tracks
    expect(onSequenceComplete).toHaveBeenCalledTimes(1);
    expect(mockStream.stop).toHaveBeenCalled();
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
      fireEvent.click(screen.getByRole('button', { name: /open front camera/i }));
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/permission denied/i);

    fireEvent.click(screen.getByRole('button', { name: /switch to photo upload/i }));
    expect(onSwitchToUpload).toHaveBeenCalledTimes(1);
  });
});
