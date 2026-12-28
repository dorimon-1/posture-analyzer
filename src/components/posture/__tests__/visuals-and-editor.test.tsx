// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import {
  getIdealDiagramSpec,
  mirrorPathD,
  mirrorX,
  IDEAL_PALETTE,
  type SvgPrimitive,
} from '../../../lib/visuals/ideal-silhouettes';
import { IdealPostureSvg } from '../IdealPostureSvg';
import { AnnotatedPhoto } from '../AnnotatedPhoto';
import { LandmarkEditor, LANDMARK_LABELS } from '../LandmarkEditor';
import {
  CANONICAL_DEVIATION_IDS,
  DRAGGABLE_LANDMARKS_BY_VIEW,
  VIEW_TYPES,
  type DeviationId,
  type ViewType,
} from '../../../lib/posture/types';
import { OVERLAY_STYLE } from '../../../lib/posture/overlays';

afterEach(() => {
  cleanup();
});

const PRIMARY_VIEW_BY_DEVIATION: Record<DeviationId, ViewType> = {
  upper_body_rotation: 'left_side',
  lower_body_rotation: 'right_side',
  thoracic_misalignment: 'front',
  head_tilt: 'front',
  rounded_shoulders: 'front',
  forward_head: 'left_side',
  shoulder_imbalance: 'back',
  hip_imbalance: 'back',
  knee_alignment: 'front',
  swayback_posture: 'left_side',
};

describe('shared posture visuals — ideal-silhouettes & IdealPostureSvg', () => {
  it("mirrors side_right coordinates via x' = 240 - x with zero SVG transform attributes", () => {
    expect(mirrorX(90)).toBe(150);
    expect(mirrorX(120)).toBe(120);
    expect(mirrorX(mirrorX(73.5))).toBe(73.5);

    const left = getIdealDiagramSpec('forward_head', 'left_side');
    const right = getIdealDiagramSpec('forward_head', 'right_side');
    expect(left.viewBox).toBe('0 0 240 480');
    expect(right.viewBox).toBe('0 0 240 480');
    expect(left.silhouetteKind).toBe('side_left');
    expect(right.silhouetteKind).toBe('side_right');
    expect(right.body.length).toBe(left.body.length);
    expect(right.guides.length).toBe(left.guides.length);

    // Verify circles and lines are mathematically mirrored via x' = 240 - x
    for (let i = 0; i < left.guides.length; i += 1) {
      const l = left.guides[i] as SvgPrimitive;
      const r = right.guides[i] as SvgPrimitive;
      expect(r.kind).toBe(l.kind);
      if (l.kind === 'line' && r.kind === 'line') {
        expect(r.x1).toBeCloseTo(240 - l.x1, 4);
        expect(r.x2).toBeCloseTo(240 - l.x2, 4);
        expect(r.y1).toBeCloseTo(l.y1, 4);
        expect(r.y2).toBeCloseTo(l.y2, 4);
      } else if (l.kind === 'circle' && r.kind === 'circle') {
        expect(r.cx).toBeCloseTo(240 - l.cx, 4);
        expect(r.cy).toBeCloseTo(l.cy, 4);
      }
    }

    // Body paths for side_left vs side_right must genuinely differ (facing left vs right)
    const leftMainPath = left.body.find((p) => p.kind === 'path');
    const rightMainPath = right.body.find((p) => p.kind === 'path');
    expect(leftMainPath?.kind).toBe('path');
    expect(rightMainPath?.kind).toBe('path');
    if (leftMainPath?.kind === 'path' && rightMainPath?.kind === 'path') {
      expect(rightMainPath.d).not.toBe(leftMainPath.d);
    }

    const { container } = render(
      <IdealPostureSvg deviationId="forward_head" primaryView="right_side" />,
    );
    expect(container.querySelector('[transform]')).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 240 480');
  });

  it('produces valid pure primitives (path/line/circle only) and emerald guides for all 10 deviations', () => {
    for (const deviationId of CANONICAL_DEVIATION_IDS) {
      const view = PRIMARY_VIEW_BY_DEVIATION[deviationId];
      const spec = getIdealDiagramSpec(deviationId, view);

      expect(spec.viewBox).toBe('0 0 240 480');
      expect(spec.body.length).toBeGreaterThan(0);
      expect(spec.guides.length).toBeGreaterThan(0);

      for (const prim of [...spec.body, ...spec.guides]) {
        expect(['path', 'line', 'circle']).toContain(prim.kind);
        expect('transform' in prim).toBe(false);
      }

      // Clinical silhouette palette check
      const hasBodyFill = spec.body.some(
        (p) => p.kind === 'path' && p.fill === IDEAL_PALETTE.bodyFill && p.stroke === IDEAL_PALETTE.bodyStroke,
      );
      expect(hasBodyFill).toBe(true);

      // Emerald guide & joint ring check
      const hasEmeraldLine = spec.guides.some(
        (p) => p.kind === 'line' && p.stroke === IDEAL_PALETTE.guideColor,
      );
      const hasEmeraldRing = spec.guides.some(
        (p) => p.kind === 'circle' && p.stroke === IDEAL_PALETTE.guideColor,
      );
      expect(hasEmeraldLine).toBe(true);
      expect(hasEmeraldRing).toBe(true);

      const { container, unmount } = render(
        <IdealPostureSvg deviationId={deviationId} primaryView={view} />,
      );
      expect(container.querySelector('[transform]')).toBeNull();
      expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 240 480');
      unmount();
    }
  });
});

describe('AnnotatedPhoto', () => {
  it('renders a plain <img> (never Next Image) plus SVG overlay primitives with OVERLAY_STYLE', () => {
    const { container } = render(
      <AnnotatedPhoto
        src="/api/assessments/1/photos/front"
        alt="Front view"
        imageWidth={900}
        imageHeight={1200}
        overlays={[
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'dashed_hline', y: 0.25, x1: 0.3, x2: 0.7 },
          { kind: 'segment', from: { x: 0.4, y: 0.3 }, to: { x: 0.6, y: 0.3 } },
          { kind: 'dot', x: 0.4, y: 0.3, landmarkIndex: 12 },
        ]}
      />,
    );

    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe('/api/assessments/1/photos/front');
    expect(img?.getAttribute('alt')).toBe('Front view');

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 900 1200');

    const circles = container.querySelectorAll('circle');
    expect(circles.length).toBe(1);
    expect(circles[0].getAttribute('fill')).toBe(OVERLAY_STYLE.dotFill);
    expect(circles[0].getAttribute('stroke')).toBe(OVERLAY_STYLE.dotStroke);

    const lines = Array.from(container.querySelectorAll('line'));
    // 2 alternating lines per dashed guide (4 total) + 1 red segment = 5 lines
    expect(lines.length).toBeGreaterThanOrEqual(5);
    const strokes = lines.map((l) => l.getAttribute('stroke'));
    expect(strokes).toContain(OVERLAY_STYLE.dashDark);
    expect(strokes).toContain(OVERLAY_STYLE.dashLight);
    expect(strokes).toContain(OVERLAY_STYLE.segmentColor);
  });

  it('hides SVG overlay when showOverlays is false', () => {
    const { container } = render(
      <AnnotatedPhoto
        src="/api/assessments/1/photos/front"
        alt="Front view"
        imageWidth={900}
        imageHeight={1200}
        showOverlays={false}
        overlays={[
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'dot', x: 0.5, y: 0.5, landmarkIndex: 11 },
        ]}
      />,
    );
    expect(container.querySelector('img')).not.toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('applies exact CSS body-zoom and remaps SVG overlay coordinates when cropRect is provided', () => {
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

    const { container } = render(
      <AnnotatedPhoto
        src="/api/assessments/1/photos/front"
        alt="Cropped front view"
        imageWidth={1600}
        imageHeight={1200}
        cropRect={cropRect}
        overlays={[
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'dot', x: 0.5, y: 0.5, landmarkIndex: 11 },
        ]}
      />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.aspectRatio).toBe('800 / 960');

    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.style.position).toBe('absolute');
    expect(img.style.maxWidth).toBe('none');
    expect(img.style.width.endsWith('%')).toBe(true);
    expect(parseFloat(img.style.width)).toBeCloseTo(200, 4);
    expect(img.style.height.endsWith('%')).toBe(true);
    expect(parseFloat(img.style.height)).toBeCloseTo(125, 4);
    expect(img.style.left.endsWith('%')).toBe(true);
    expect(parseFloat(img.style.left)).toBeCloseTo(-50, 4);
    expect(img.style.top.endsWith('%')).toBe(true);
    expect(parseFloat(img.style.top)).toBeCloseTo(-12.5, 4);

    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 800 960');

    const circle = container.querySelector('circle');
    expect(Number(circle?.getAttribute('cx'))).toBeCloseTo(400, 4);
    expect(Number(circle?.getAttribute('cy'))).toBeCloseTo(480, 4);
  });
});

describe('LandmarkEditor', () => {
  it('renders exact draggable subset per view, clamps keyboard nudges to [0.02, 0.98], and calls onResetView', () => {
    const onChange = vi.fn();
    const onResetView = vi.fn();
    const auto = Array.from({ length: 33 }, () => ({ x: 0.02, y: 0.5, z: 0, visibility: 1 }));

    const { getAllByRole, getByRole } = render(
      <LandmarkEditor
        view="left_side"
        src="/test.jpg"
        imageWidth={900}
        imageHeight={1200}
        autoLandmarks={auto}
        manualOverrides={{}}
        onChange={onChange}
        onResetView={onResetView}
      />,
    );

    const handles = getAllByRole('slider');
    expect(handles).toHaveLength(DRAGGABLE_LANDMARKS_BY_VIEW.left_side.length);

    // Left nudge at lower bound clamps to 0.02
    fireEvent.keyDown(handles[0], { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ 7: { x: 0.02, y: 0.5 } }));

    // Right nudge moves by 0.002; Shift+Right moves by 0.01
    fireEvent.keyDown(handles[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ 7: { x: 0.022, y: 0.5 } }));

    fireEvent.keyDown(handles[0], { key: 'ArrowRight', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ 7: { x: 0.03, y: 0.5 } }));

    fireEvent.click(getByRole('button', { name: /reset/i }));
    expect(onResetView).toHaveBeenCalledTimes(1);
  });

  it('renders the exact draggable landmark count for every view (front 14, back 8, side 6)', () => {
    const auto = Array.from({ length: 33 }, (_, i) => ({
      x: 0.2 + (i % 5) * 0.15,
      y: 0.1 + Math.floor(i / 5) * 0.12,
      z: 0,
      visibility: 1,
    }));

    for (const view of VIEW_TYPES) {
      const { getAllByRole, unmount } = render(
        <LandmarkEditor
          view={view}
          src={`/test-${view}.jpg`}
          imageWidth={900}
          imageHeight={1200}
          autoLandmarks={auto}
          manualOverrides={{}}
          onChange={vi.fn()}
          onResetView={vi.fn()}
        />,
      );
      expect(getAllByRole('slider')).toHaveLength(DRAGGABLE_LANDMARKS_BY_VIEW[view].length);
      unmount();
    }
  });

  it('supports pointer dragging, clamps to [0.02, 0.98], and shows anatomical label + alignment guides on hover/active', () => {
    const onChange = vi.fn();
    const auto = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));

    const { container, getAllByRole, getByText } = render(
      <LandmarkEditor
        view="front"
        src="/front.jpg"
        imageWidth={900}
        imageHeight={1200}
        autoLandmarks={auto}
        manualOverrides={{}}
        onChange={onChange}
        onResetView={vi.fn()}
      />,
    );

    const stage = container.querySelector('[data-testid="landmark-editor-stage"]') as HTMLElement;
    expect(stage).not.toBeNull();
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      width: 400,
      height: 600,
      right: 500,
      bottom: 650,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });

    const handles = getAllByRole('slider');
    const firstIdx = DRAGGABLE_LANDMARKS_BY_VIEW.front[0]; // 2 = Left Eye

    // Hover shows anatomical label tooltip and dashed alignment guide lines
    fireEvent.pointerEnter(handles[0]);
    expect(getByText(new RegExp(LANDMARK_LABELS[firstIdx], 'i'))).toBeTruthy();
    expect(container.querySelectorAll('[data-testid="landmark-guide-line"]').length).toBeGreaterThanOrEqual(2);

    // Drag inside bounds: clientX=300 => (300-100)/400 = 0.5, clientY=200 => (200-50)/600 = 0.25
    fireEvent.pointerDown(handles[0], { pointerId: 1, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(handles[0], { pointerId: 1, clientX: 300, clientY: 200 });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ [firstIdx]: { x: 0.5, y: 0.25 } }));

    // Drag far outside bounds clamps to [0.02, 0.98]
    fireEvent.pointerMove(handles[0], { pointerId: 1, clientX: 1000, clientY: -200 });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ [firstIdx]: { x: 0.98, y: 0.02 } }),
    );

    fireEvent.pointerUp(handles[0], { pointerId: 1, clientX: 1000, clientY: -200 });
  });

  it('preserves existing manualOverrides, clamps upper bounds to 0.98 on ArrowRight/ArrowDown, and renders overlays', () => {
    const onChange = vi.fn();
    const auto = Array.from({ length: 33 }, () => ({ x: 0.98, y: 0.98, z: 0, visibility: 1 }));
    const existing = { 12: { x: 0.42, y: 0.31 } };

    const { container, getAllByRole } = render(
      <LandmarkEditor
        view="back"
        src="/back.jpg"
        imageWidth={900}
        imageHeight={1200}
        autoLandmarks={auto}
        manualOverrides={existing}
        overlays={[
          { kind: 'dashed_vline', x: 0.5 },
          { kind: 'segment', from: { x: 0.4, y: 0.3 }, to: { x: 0.6, y: 0.3 } },
        ]}
        onChange={onChange}
        onResetView={vi.fn()}
      />,
    );

    // Overlays rendered via AnnotatedPhoto
    expect(container.querySelectorAll('line').length).toBeGreaterThanOrEqual(3);

    const handles = getAllByRole('slider'); // first back landmark is 11 (Left Shoulder)
    fireEvent.keyDown(handles[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith({
      12: { x: 0.42, y: 0.31 },
      11: { x: 0.98, y: 0.98 },
    });

    fireEvent.keyDown(handles[0], { key: 'ArrowDown', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith({
      12: { x: 0.42, y: 0.31 },
      11: { x: 0.98, y: 0.98 },
    });

    // Verify mirrorPathD is an exact involution and all side-view specs use PDF-safe hex colors
    for (const dev of ['upper_body_rotation', 'lower_body_rotation', 'forward_head', 'swayback_posture'] as const) {
      const left = getIdealDiagramSpec(dev, 'left_side');
      const right = getIdealDiagramSpec(dev, 'right_side');
      for (const prim of left.body) {
        if (prim.kind === 'path') {
          expect(mirrorPathD(mirrorPathD(prim.d))).toBe(prim.d);
        }
      }
      expect(JSON.stringify(right)).not.toContain('var(');
      expect(JSON.stringify(right)).not.toContain('NaN');
    }
  });

  it('enforces dir="ltr" on photo/editor stages and renders Hebrew labels under I18nProvider(he)', async () => {
    const { I18nProvider } = await import('../../i18n/I18nProvider');
    const auto = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));

    const { container, getAllByRole, getByRole, getByText } = render(
      <I18nProvider initialLocale="he">
        <div>
          <IdealPostureSvg deviationId="forward_head" primaryView="left_side" />
          <LandmarkEditor
            view="front"
            src="/front-he.jpg"
            imageWidth={900}
            imageHeight={1200}
            autoLandmarks={auto}
            manualOverrides={{}}
            onChange={vi.fn()}
            onResetView={vi.fn()}
          />
        </div>
      </I18nProvider>,
    );

    // IdealPostureSvg renders Hebrew aria-label
    const idealSvg = container.querySelector('svg[role="img"]');
    expect(idealSvg?.getAttribute('aria-label')).toContain('יישור אידיאלי');
    expect(idealSvg?.getAttribute('aria-label')).toContain('ראש קדמי');

    // LandmarkEditor stage & nested AnnotatedPhoto explicitly enforce dir="ltr"
    const stage = container.querySelector('[data-testid="landmark-editor-stage"]');
    expect(stage?.getAttribute('dir')).toBe('ltr');
    const annotatedContainer = stage?.querySelector('div[dir="ltr"]');
    expect(annotatedContainer).not.toBeNull();

    // Hebrew toolbar, reset button, and landmark tooltip on hover
    expect(getByRole('button', { name: 'איפוס נקודות' })).toBeTruthy();
    const handles = getAllByRole('slider');
    expect(handles[0].getAttribute('aria-label')).toBe('עין שמאל');
    fireEvent.pointerEnter(handles[0]);
    expect(getByText('עין שמאל')).toBeTruthy();
  });
});
