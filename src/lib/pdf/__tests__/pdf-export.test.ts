import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import type {
  AssessmentDetail,
  AssessmentViewDto,
} from '@/lib/api/assessment-schemas';
import { analyzePosture } from '@/lib/posture/analyze';
import { NON_DIAGNOSTIC_DISCLAIMER } from '@/lib/posture/educational-copy';
import { OVERLAY_STYLE } from '@/lib/posture/overlays';
import { VIEW_TYPES, type ViewType } from '@/lib/posture/types';
import { makeSyntheticQuad } from '@/lib/posture/__tests__/fixtures';
import {
  bakePhotoWithOverlays,
  bakeAssessmentPdfImages,
} from '../bake-overlays';
import {
  PostureReportDocument,
  buildTocEntries,
} from '../PostureReportDocument';
import { exportAssessmentPdf } from '../export-pdf';

// Minimal valid 1x1 JPEG data URL for Node PDF rendering tests
const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

function makeAssessment(
  mode: 'none' | 'partial' | 'all10',
  opts?: { withWarnings?: boolean },
): AssessmentDetail {
  const quad =
    mode === 'none'
      ? makeSyntheticQuad()
      : mode === 'partial'
        ? makeSyntheticQuad({
            forwardHeadDeg: 14,
            shoulderImbDeg: 2.5,
          })
        : makeSyntheticQuad({
            upperRotDeg: 9,
            lowerRotDeg: 11,
            thoracicLeanDeg: 2.5,
            headTiltDeg: 3.5,
            roundedShDeg: 7.5,
            forwardHeadDeg: 14,
            shoulderImbDeg: 2.5,
            hipImbDeg: 2.5,
            kneeVarusDeg: 5.5,
            swaybackDeg: 7.5,
          });

  const res = analyzePosture(quad);
  const toViewDto = (view: ViewType): AssessmentViewDto => ({
    ...quad[view],
    blobPathname: `users/u1/assessments/a1/${view}.jpg`,
    blobByteSize: 1000,
    photoUrl: `https://store.private.blob.vercel-storage.com/users/u1/${view}.jpg?sig=secret`,
    photoProxyUrl: `/api/assessments/a1/photos/${view}`,
    validationWarnings: [],
  });

  const views: Record<ViewType, AssessmentViewDto> = {
    front: toViewDto('front'),
    left_side: toViewDto('left_side'),
    right_side: toViewDto('right_side'),
    back: toViewDto('back'),
  };

  const deviations = opts?.withWarnings
    ? res.deviations.map((d) => ({
        ...d,
        warnings: ['Stance slightly shifted between views; review landmarks if needed.'],
      }))
    : res.deviations;

  return {
    id: 'a1',
    label: 'Baseline',
    notes: opts?.withWarnings
      ? 'Morning standing check after mobility warm-up with tripod placed at hip height.'
      : 'Morning standing check',
    takenAt: '2026-12-27T09:17:00Z',
    overallScore: res.score,
    deviationsCount: res.deviationsCount,
    estimatedCameraRollDeg: opts?.withWarnings ? 1.8 : res.estimatedCameraRollDeg,
    globalWarnings: opts?.withWarnings
      ? [
          'Camera appears tilted ~1.8°; front/back tilt auto-compensated.',
          'Ensure heels are evenly aligned during side captures.',
        ]
      : res.globalWarnings,
    faceBlurApplied: true,
    views,
    deviations,
  };
}

function makeCanvasStub() {
  const strokeStyles: string[] = [];
  const fillStyles: string[] = [];
  const ctx = {
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(() => {
      strokeStyles.push(String(ctx.strokeStyle));
    }),
    arc: vi.fn(),
    fill: vi.fn(() => {
      fillStyles.push(String(ctx.fillStyle));
    }),
    save: vi.fn(),
    restore: vi.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineDashOffset: 0,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    toDataURL: vi.fn(() => TINY_JPEG),
  };
  return { ctx, canvas, strokeStyles, fillStyles };
}

async function renderPdfToBuffer(
  element: React.ReactElement,
): Promise<Buffer> {
  const stream = await pdf(element as never).toBuffer();
  const chunks: Buffer[] = [];
  for await (const chunk of stream as unknown as AsyncIterable<Buffer>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function countPdfPages(buf: Buffer): number {
  const matches = buf.toString('latin1').match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : 0;
}

/**
 * Extract readable text runs from uncompressed & FlateDecode PDF content streams
 * so tests can verify actual rendered strings in the generated PDF bytes.
 */
function extractPdfText(buf: Buffer): string {
  const raw = buf.toString('latin1');
  const lines: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;

  const decodeHex = (hexStr: string): string => {
    let out = '';
    for (let i = 0; i + 1 < hexStr.length; i += 2) {
      const code = parseInt(hexStr.slice(i, i + 2), 16);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
    }
    return out;
  };

  while ((match = streamRe.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    let decoded = '';
    try {
      decoded = inflateSync(streamBytes).toString('latin1');
    } catch {
      decoded = match[1];
    }

    // Parse PDF TJ arrays (`[<...> -12 <...>] TJ`) and Tj strings (`(...) Tj` / `<...> Tj`)
    const tjArrayRe = /\[([\s\S]*?)\]\s*TJ/g;
    let arr: RegExpExecArray | null;
    while ((arr = tjArrayRe.exec(decoded)) !== null) {
      let run = '';
      const tokenRe = /<([0-9A-Fa-f]+)>|\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let tok: RegExpExecArray | null;
      while ((tok = tokenRe.exec(arr[1])) !== null) {
        if (tok[1]) {
          run += decodeHex(tok[1]);
        } else if (tok[2]) {
          run += tok[2]
            .replace(/\\\(/g, '(')
            .replace(/\\\)/g, ')')
            .replace(/\\\\/g, '\\');
        }
      }
      if (run.length > 0) lines.push(run);
    }

    const tjSingleRe = /(?:<([0-9A-Fa-f]+)>|\(([^()\\]*(?:\\.[^()\\]*)*)\))\s*Tj/g;
    let single: RegExpExecArray | null;
    while ((single = tjSingleRe.exec(decoded)) !== null) {
      if (single[1]) {
        const s = decodeHex(single[1]);
        if (s.length > 0) lines.push(s);
      } else if (single[2]) {
        lines.push(
          single[2]
            .replace(/\\\(/g, '(')
            .replace(/\\\)/g, ')')
            .replace(/\\\\/g, '\\'),
        );
      }
    }
  }

  return lines.join('\n');
}

describe('Client-side PDF export & overlay baking', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('bake-overlays.ts', () => {
    it('fetches same-origin proxy URL, draws OVERLAY_STYLE primitives onto canvas, returns JPEG data URL, and closes bitmap', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
      });
      const closeBitmap = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal(
        'createImageBitmap',
        vi.fn().mockResolvedValue({ width: 900, height: 1200, close: closeBitmap }),
      );
      const { ctx, canvas, strokeStyles, fillStyles } = makeCanvasStub();
      vi.stubGlobal('document', {
        createElement: vi.fn(() => canvas),
      });

      const dataUrl = await bakePhotoWithOverlays(
        '/api/assessments/a1/photos/front',
        [
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'dashed_hline', y: 0.25, x1: 0.3, x2: 0.7 },
          { kind: 'segment', from: { x: 0.4, y: 0.25 }, to: { x: 0.6, y: 0.25 } },
          { kind: 'dot', x: 0.4, y: 0.25, landmarkIndex: 11 },
        ],
        { maxEdge: 1000, quality: 0.85 },
      );

      expect(dataUrl).toBe(TINY_JPEG);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('/api/assessments/a1/photos/front', {
        credentials: 'same-origin',
      });
      expect(canvas.width).toBe(750);
      expect(canvas.height).toBe(1000);
      expect(ctx.drawImage).toHaveBeenCalledTimes(1);
      expect(strokeStyles).toContain(OVERLAY_STYLE.dashLight);
      expect(strokeStyles).toContain(OVERLAY_STYLE.dashDark);
      expect(strokeStyles).toContain(OVERLAY_STYLE.segmentColor);
      expect(strokeStyles).toContain(OVERLAY_STYLE.dotStroke);
      expect(fillStyles).toContain(OVERLAY_STYLE.dotFill);
      expect(canvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.85);
      expect(closeBitmap).toHaveBeenCalledTimes(1);
    });

    it('rejects cross-origin blob.vercel-storage.com URLs without calling fetch', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        bakePhotoWithOverlays(
          'https://store.private.blob.vercel-storage.com/users/u1/front.jpg?sig=1',
          [],
        ),
      ).rejects.toThrow(/same-origin/i);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('bakeAssessmentPdfImages fetches all 4 views strictly via same-origin photoProxyUrl (never vercel-storage.com) and closes bitmaps', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
      });
      const closeSpies: Array<ReturnType<typeof vi.fn>> = [];
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal(
        'createImageBitmap',
        vi.fn().mockImplementation(async () => {
          const close = vi.fn();
          closeSpies.push(close);
          return { width: 900, height: 1200, close };
        }),
      );
      const { canvas } = makeCanvasStub();
      vi.stubGlobal('document', {
        createElement: vi.fn(() => canvas),
      });

      const assessment = makeAssessment('all10');
      const baked = await bakeAssessmentPdfImages(assessment);

      const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(calledUrls).toHaveLength(4);
      expect(calledUrls.every((u) => u.startsWith('/api/assessments/a1/photos/'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('vercel-storage.com'))).toBe(false);
      expect(Object.keys(baked.coverByView).sort()).toEqual([...VIEW_TYPES].sort());
      expect(Object.keys(baked.deviationById)).toHaveLength(10);
      expect(closeSpies).toHaveLength(4);
      for (const close of closeSpies) {
        expect(close).toHaveBeenCalledTimes(1);
      }
    });

    it('draws cropped sub-rect and remapped overlays when cropRect is provided', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
      });
      const bitmap = { width: 1600, height: 1200, close: vi.fn() };
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
      const { ctx, canvas } = makeCanvasStub();
      vi.stubGlobal('document', {
        createElement: vi.fn(() => canvas),
      });

      const cropRect = {
        x: 0.25,
        y: 0.1,
        w: 0.5,
        h: 0.8,
        pixelX: 400,
        pixelY: 120,
        pixelW: 800,
        pixelH: 960,
      };

      await bakePhotoWithOverlays(
        '/api/assessments/a1/photos/front',
        [{ kind: 'dot', x: 0.5, y: 0.5, landmarkIndex: 11 }],
        { maxEdge: 1000, quality: 0.85, cropRect },
      );

      expect(canvas.width).toBe(800);
      expect(canvas.height).toBe(960);
      expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 400, 120, 800, 960, 0, 0, 800, 960);
      // Dot at full-image (0.5, 0.5) maps to cropped (0.5, 0.5) -> pixel (400, 480)
      expect(ctx.arc).toHaveBeenCalledWith(400, 480, expect.any(Number), 0, Math.PI * 2);
    });
  });

  describe('PostureReportDocument.tsx', () => {
    it('contains the React Compiler function-level "use no memo" directive', () => {
      const src = readFileSync(
        path.resolve(__dirname, '../PostureReportDocument.tsx'),
        'utf8',
      );
      expect(src).toMatch(/'use no memo'|"use no memo"/);
    });

    it('buildTocEntries numbers detected deviations 1..10 (never 0.) and returns [] for 0 deviations', () => {
      const all10 = makeAssessment('all10');
      const toc10 = buildTocEntries(all10.deviations);
      expect(toc10).toHaveLength(10);
      expect(toc10[0].number).toBe(1);
      expect(toc10[9].number).toBe(10);
      expect(toc10[9].title).toBe('Swayback posture');
      expect(toc10[9].label).toBe('10. Swayback posture');
      expect(toc10.some((entry) => entry.number === 0)).toBe(false);
      expect(toc10.some((entry) => entry.label.startsWith('0.'))).toBe(false);

      const none = makeAssessment('none');
      expect(buildTocEntries(none.deviations)).toEqual([]);

      const partial = makeAssessment('partial');
      const tocPartial = buildTocEntries(partial.deviations);
      expect(tocPartial.length).toBe(partial.deviationsCount);
      expect(tocPartial.map((e) => e.number)).toEqual(
        Array.from({ length: tocPartial.length }, (_, i) => i + 1),
      );
    });

    it('renders valid %PDF bytes for 0-deviation (3 pages), partial-deviation (5 pages), and 10-deviation (13 pages) reports with zero orphan pages', async () => {
      const coverPhotos: Record<ViewType, string> = {
        front: TINY_JPEG,
        left_side: TINY_JPEG,
        right_side: TINY_JPEG,
        back: TINY_JPEG,
      };

      // 0-deviation report
      const noneAssessment = makeAssessment('none');
      const noneBuf = await renderPdfToBuffer(
        React.createElement(PostureReportDocument, {
          assessment: noneAssessment,
          coverPhotos,
          deviationPhotos: {},
          showEducationalCopy: true,
        }),
      );
      expect(noneBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(countPdfPages(noneBuf)).toBe(3);
      const noneText = extractPdfText(noneBuf);
      expect(noneText).toContain('Your posture score is');
      expect(noneText).toContain('All measured posture indicators are within normal range');
      expect(noneText).toContain(NON_DIAGNOSTIC_DISCLAIMER);

      // Partial-deviation report (2 detected -> 5 pages)
      const partialAssessment = makeAssessment('partial');
      const partialPhotos = Object.fromEntries(
        partialAssessment.deviations.map((d) => [d.id, TINY_JPEG]),
      );
      const partialBuf = await renderPdfToBuffer(
        React.createElement(PostureReportDocument, {
          assessment: partialAssessment,
          coverPhotos,
          deviationPhotos: partialPhotos,
          showEducationalCopy: true,
        }),
      );
      expect(partialBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(countPdfPages(partialBuf)).toBe(5);

      // 10-deviation report with warnings & educational copy (strictly 13 pages, zero orphan bullets)
      const all10Assessment = makeAssessment('all10', { withWarnings: true });
      const all10Photos = Object.fromEntries(
        all10Assessment.deviations.map((d) => [d.id, TINY_JPEG]),
      );
      const all10Buf = await renderPdfToBuffer(
        React.createElement(PostureReportDocument, {
          assessment: all10Assessment,
          coverPhotos,
          deviationPhotos: all10Photos,
          showEducationalCopy: true,
        }),
      );
      expect(all10Buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(countPdfPages(all10Buf)).toBe(13);
      const all10Text = extractPdfText(all10Buf);
      expect(all10Text).toContain('10.');
      expect(all10Text).toContain('Swayback posture');
      expect(all10Text).toContain('How does it affect you?');
      expect(all10Text).toContain('Why did it happen?');
      expect(all10Text).toContain(NON_DIAGNOSTIC_DISCLAIMER);

      // 10-deviation report with educational copy disabled (still strictly 13 pages)
      const noCopyBuf = await renderPdfToBuffer(
        React.createElement(PostureReportDocument, {
          assessment: all10Assessment,
          coverPhotos,
          deviationPhotos: all10Photos,
          showEducationalCopy: false,
        }),
      );
      expect(noCopyBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(countPdfPages(noCopyBuf)).toBe(13);
      const noCopyText = extractPdfText(noCopyBuf);
      expect(noCopyText).not.toContain('How does it affect you?');
      expect(noCopyText).toContain(NON_DIAGNOSTIC_DISCLAIMER);
    });
  });

  describe('export-pdf.ts', () => {
    it('fetches same-origin photos, downloads posture-report-YYYY-MM-DD.pdf, and revokes object URL', async () => {
      const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:posture-mock');
      const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
      });
      vi.stubGlobal('fetch', fetchMock);
      vi.stubGlobal(
        'createImageBitmap',
        vi.fn().mockResolvedValue({ width: 900, height: 1200, close: vi.fn() }),
      );

      const { canvas } = makeCanvasStub();
      const anchor = {
        href: '',
        download: '',
        style: {} as Record<string, string>,
        click: vi.fn(),
      };
      const appendChild = vi.fn();
      const removeChild = vi.fn();

      vi.stubGlobal('document', {
        body: { appendChild, removeChild },
        createElement: vi.fn((tag: string) => (tag === 'a' ? anchor : canvas)),
      });

      await exportAssessmentPdf(makeAssessment('none'));

      const calledUrls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(calledUrls).toHaveLength(4);
      expect(calledUrls.every((u) => u.startsWith('/api/assessments/a1/photos/'))).toBe(true);

      expect(createUrl).toHaveBeenCalledTimes(1);
      const blobArg = createUrl.mock.calls[0]?.[0];
      expect(blobArg).toBeInstanceOf(Blob);

      expect(anchor.href).toBe('blob:posture-mock');
      expect(anchor.download).toBe('posture-report-2026-12-27.pdf');
      expect(appendChild).toHaveBeenCalledWith(anchor);
      expect(anchor.click).toHaveBeenCalledTimes(1);
      expect(removeChild).toHaveBeenCalledWith(anchor);
      expect(revokeUrl).toHaveBeenCalledWith('blob:posture-mock');
    });

    it('always revokes temporary object URL in finally even when anchor.click() throws', async () => {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:throw-mock');
      const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          blob: async () => new Blob(['fake-jpg'], { type: 'image/jpeg' }),
        }),
      );
      vi.stubGlobal(
        'createImageBitmap',
        vi.fn().mockResolvedValue({ width: 900, height: 1200, close: vi.fn() }),
      );

      const { canvas } = makeCanvasStub();
      const anchor = {
        href: '',
        download: '',
        style: {} as Record<string, string>,
        click: vi.fn(() => {
          throw new Error('simulated click failure');
        }),
      };

      vi.stubGlobal('document', {
        body: { appendChild: vi.fn(), removeChild: vi.fn() },
        createElement: vi.fn((tag: string) => (tag === 'a' ? anchor : canvas)),
      });

      await expect(
        exportAssessmentPdf(makeAssessment('none'), { showEducationalCopy: false }),
      ).rejects.toThrow('simulated click failure');
      expect(revokeUrl).toHaveBeenCalledWith('blob:throw-mock');
    });
  });
});
