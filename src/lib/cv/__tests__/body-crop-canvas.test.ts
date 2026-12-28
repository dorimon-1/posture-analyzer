import { describe, it, expect, vi, afterEach } from 'vitest';
import type { BodyCropRect } from '../../posture/body-crop';
import { cropCanvasToBody } from '../body-crop-canvas';

function makeCrop(
  pixelX: number,
  pixelY: number,
  pixelW: number,
  pixelH: number,
  imgW = 2000,
  imgH = 2000,
): BodyCropRect {
  return {
    x: pixelX / imgW,
    y: pixelY / imgH,
    w: pixelW / imgW,
    h: pixelH / imgH,
    pixelX,
    pixelY,
    pixelW,
    pixelH,
  };
}

describe('cropCanvasToBody', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns null when document is undefined or source canvas lacks getContext (stub-canvas safe)', () => {
    const crop = makeCrop(200, 100, 500, 1000, 1600, 1200);

    // No document in Node environment
    const stubSource = {
      width: 1600,
      height: 1200,
      getContext: vi.fn(() => ({})),
    } as unknown as HTMLCanvasElement;
    expect(cropCanvasToBody(stubSource, crop)).toBeNull();

    // Stub canvas without getContext (as used in unit tests)
    vi.stubGlobal('document', {
      createElement: vi.fn(),
    });
    const noGetContextStub = {
      toDataURL: () => 'data:image/jpeg;base64,AA',
    } as unknown as HTMLCanvasElement;
    expect(cropCanvasToBody(noGetContextStub, crop)).toBeNull();

    // Null 2D context on created output canvas
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => null,
      })),
    });
    expect(cropCanvasToBody(stubSource, crop)).toBeNull();
  });

  it('draws exact sub-rect onto output canvas at 1x when already within [minWidth, maxEdge]', () => {
    const drawImage = vi.fn();
    const outCtx = { drawImage, imageSmoothingEnabled: false };
    const outCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => outCtx),
    };
    vi.stubGlobal('document', {
      createElement: vi.fn(() => outCanvas),
    });

    const source = {
      width: 1600,
      height: 1200,
      getContext: vi.fn(() => ({})),
    } as unknown as HTMLCanvasElement;
    const crop = makeCrop(520, 140, 540, 1000, 1600, 1200);

    const result = cropCanvasToBody(source, crop);
    expect(result).not.toBeNull();
    expect(result?.width).toBe(540);
    expect(result?.height).toBe(1000);
    expect(outCanvas.width).toBe(540);
    expect(outCanvas.height).toBe(1000);
    expect(outCtx.imageSmoothingEnabled).toBe(true);
    expect(drawImage).toHaveBeenCalledWith(source, 520, 140, 540, 1000, 0, 0, 540, 1000);
  });

  it('upscales narrow crops to minWidth (default 480) and caps upscale at 2x', () => {
    const drawImage = vi.fn();
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage, imageSmoothingEnabled: true }),
      })),
    });

    const source = {
      width: 1200,
      height: 900,
      getContext: vi.fn(() => ({})),
    } as unknown as HTMLCanvasElement;

    // 320x640 -> 1.5x upscale to 480x960
    const res1 = cropCanvasToBody(source, makeCrop(400, 100, 320, 640, 1200, 900));
    expect(res1?.width).toBe(480);
    expect(res1?.height).toBe(960);

    // 200x400 -> capped at 2x upscale to 400x800
    const res2 = cropCanvasToBody(source, makeCrop(450, 150, 200, 400, 1200, 900));
    expect(res2?.width).toBe(400);
    expect(res2?.height).toBe(800);
  });

  it('caps longest edge at maxEdge (default 1200) and supports custom options', () => {
    const drawImage = vi.fn();
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage, imageSmoothingEnabled: true }),
      })),
    });

    const source = {
      width: 2400,
      height: 2400,
      getContext: vi.fn(() => ({})),
    } as unknown as HTMLCanvasElement;

    // 900x1800 -> downscaled to 600x1200
    const res = cropCanvasToBody(source, makeCrop(700, 200, 900, 1800, 2400, 2400));
    expect(res?.width).toBe(600);
    expect(res?.height).toBe(1200);

    // Custom maxEdge=800
    const custom = cropCanvasToBody(source, makeCrop(700, 200, 600, 1000, 2400, 2400), {
      maxEdge: 800,
      minWidth: 320,
    });
    expect(custom?.width).toBe(480);
    expect(custom?.height).toBe(800);
  });
});
