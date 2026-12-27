import { describe, it, expect, vi, afterEach } from 'vitest';
import { normalizeImageToCanvas, renderBlurredJpeg } from '../image-preprocess';

describe('image-preprocess', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Review Focus #1: EXIF orientation applied before measuring width/height & resizing <= 1200px
  it('calls createImageBitmap with imageOrientation: from-image, caps long edge at 1200, and flips horizontally when requested', async () => {
    const drawImage = vi.fn();
    const scale = vi.fn();
    const translate = vi.fn();
    const close = vi.fn();
    const createBitmap = vi.fn().mockResolvedValue({ width: 1800, height: 2400, close });
    vi.stubGlobal('createImageBitmap', createBitmap);
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, scale, translate }) }),
    });

    const res = await normalizeImageToCanvas(new Blob(['x']), { flippedHorizontal: true });
    expect(createBitmap).toHaveBeenCalledWith(expect.any(Blob), { imageOrientation: 'from-image' });
    expect(res.width).toBe(900);
    expect(res.height).toBe(1200);
    expect(translate).toHaveBeenCalledWith(900, 0);
    expect(scale).toHaveBeenCalledWith(-1, 1);
    expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 1800, height: 2400 }), 0, 0, 900, 1200);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('preserves dimensions when already within maxEdge, omits flip by default, and respects custom maxEdge', async () => {
    const drawImage = vi.fn();
    const scale = vi.fn();
    const translate = vi.fn();
    const close = vi.fn();
    const createBitmap = vi
      .fn()
      .mockResolvedValueOnce({ width: 800, height: 600, close })
      .mockResolvedValueOnce({ width: 2000, height: 1000, close });
    vi.stubGlobal('createImageBitmap', createBitmap);
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage, scale, translate }) }),
    });

    const small = await normalizeImageToCanvas(new Blob(['a']));
    expect(small.width).toBe(800);
    expect(small.height).toBe(600);
    expect(scale).not.toHaveBeenCalled();
    expect(translate).not.toHaveBeenCalled();

    const custom = await normalizeImageToCanvas(new Blob(['b']), { maxEdge: 1000 });
    expect(custom.width).toBe(1000);
    expect(custom.height).toBe(500);
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('closes bitmap in finally even when canvas context is unavailable', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 600, height: 800, close }));
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });

    await expect(normalizeImageToCanvas(new Blob(['x']))).rejects.toThrow(/2d context/i);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('uses downscale-upscale pixelation fallback when forcePixelate is true', async () => {
    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
    const ctxMock = {
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      imageSmoothingEnabled: true,
    };
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctxMock, toBlob }),
    });
    const src = { width: 600, height: 800 } as unknown as HTMLCanvasElement;
    const blob = await renderBlurredJpeg(src, { x: 0.4, y: 0.1, w: 0.2, h: 0.15 }, { forcePixelate: true, quality: 0.85 });
    expect(blob.type).toBe('image/jpeg');
    expect(drawImage.mock.calls.length).toBeGreaterThanOrEqual(3); // base + downscale + upscale
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });

  it('automatically uses pixelation fallback when ctx.filter is unsupported (Safari fallback)', async () => {
    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
    // Deliberately omit `filter` property to simulate unsupported ctx.filter
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage,
          save: vi.fn(),
          restore: vi.fn(),
          beginPath: vi.fn(),
          rect: vi.fn(),
          clip: vi.fn(),
          imageSmoothingEnabled: true,
        }),
        toBlob,
      }),
    });

    const src = { width: 600, height: 800 } as unknown as HTMLCanvasElement;
    const blob = await renderBlurredJpeg(src, { x: 0.35, y: 0.1, w: 0.3, h: 0.2 });
    expect(blob.type).toBe('image/jpeg');
    expect(drawImage.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });

  it('uses native ctx.filter blur when supported and forcePixelate is not set', async () => {
    const drawImage = vi.fn();
    const appliedFilters: string[] = [];
    let currentFilter = 'none';
    const ctxMock = {
      drawImage,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      imageSmoothingEnabled: true,
      get filter() {
        return currentFilter;
      },
      set filter(v: string) {
        currentFilter = v;
        appliedFilters.push(v);
      },
    };
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctxMock, toBlob }),
    });

    const src = { width: 600, height: 800 } as unknown as HTMLCanvasElement;
    const blob = await renderBlurredJpeg(src, { x: 0.4, y: 0.1, w: 0.2, h: 0.15 });
    expect(blob.type).toBe('image/jpeg');
    expect(drawImage).toHaveBeenCalledTimes(2); // base + blurred pass
    expect(appliedFilters.some((f) => f.startsWith('blur('))).toBe(true);
    expect(currentFilter).toBe('none');
  });

  it('exports JPEG directly without applying blur when blurBox is null', async () => {
    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage }),
        toBlob,
      }),
    });

    const src = { width: 600, height: 800 } as unknown as HTMLCanvasElement;
    const blob = await renderBlurredJpeg(src, null, { quality: 0.9 });
    expect(blob.type).toBe('image/jpeg');
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.9);
  });
});
