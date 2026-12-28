import { OVERLAY_STYLE } from '../../lib/posture/overlays';
import type { OverlayPrimitive } from '../../lib/posture/types';

export interface AnnotatedPhotoProps {
  src: string;
  alt: string;
  imageWidth: number;
  imageHeight: number;
  overlays: OverlayPrimitive[];
  showOverlays?: boolean;
  className?: string;
}

export function AnnotatedPhoto({
  src,
  alt,
  imageWidth,
  imageHeight,
  overlays,
  showOverlays = true,
  className = '',
}: AnnotatedPhotoProps) {
  const safeWidth = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 900;
  const safeHeight = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 1200;
  const scale = Math.max(safeHeight, 1) / 1000;

  const dashLen = 6 * scale;
  const dashArray = `${dashLen} ${dashLen}`;
  const dashWidth = 2 * scale;
  const segmentWidth = 2.5 * scale;
  const dotRadius = 5 * scale;
  const dotStrokeWidth = 1.5 * scale;

  const dashedPrimitives = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dashed_vline' | 'dashed_hline' }> =>
      p.kind === 'dashed_vline' || p.kind === 'dashed_hline',
  );
  const segmentPrimitives = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'segment' }> => p.kind === 'segment',
  );
  const dotPrimitives = overlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dot' }> => p.kind === 'dot',
  );

  return (
    <div
      dir="ltr"
      className={`relative overflow-hidden rounded-xl bg-slate-900/5 ${className}`.trim()}
      style={{ aspectRatio: `${safeWidth} / ${safeHeight}` }}
    >
      {/* Plain <img> intentionally used instead of next/image to consume 0 Vercel Image Optimization quota */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        width={safeWidth}
        height={safeHeight}
        draggable={false}
        className="block h-full w-full select-none object-fill"
      />

      {showOverlays && overlays.length > 0 ? (
        <svg
          viewBox={`0 0 ${safeWidth} ${safeHeight}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
        >
          {/* 1. Alternating dark + white dashed plumb/level guides for contrast on any background */}
          {dashedPrimitives.map((prim, idx) => {
            const coords =
              prim.kind === 'dashed_vline'
                ? {
                    x1: prim.x * safeWidth,
                    y1: (prim.y1 ?? 0) * safeHeight,
                    x2: prim.x * safeWidth,
                    y2: (prim.y2 ?? 1) * safeHeight,
                  }
                : {
                    x1: (prim.x1 ?? 0) * safeWidth,
                    y1: prim.y * safeHeight,
                    x2: (prim.x2 ?? 1) * safeWidth,
                    y2: prim.y * safeHeight,
                  };
            return (
              <g key={`dash-${idx}`}>
                <line
                  x1={coords.x1}
                  y1={coords.y1}
                  x2={coords.x2}
                  y2={coords.y2}
                  stroke={OVERLAY_STYLE.dashLight}
                  strokeWidth={dashWidth}
                  strokeDasharray={dashArray}
                  strokeDashoffset={dashLen}
                />
                <line
                  x1={coords.x1}
                  y1={coords.y1}
                  x2={coords.x2}
                  y2={coords.y2}
                  stroke={OVERLAY_STYLE.dashDark}
                  strokeWidth={dashWidth}
                  strokeDasharray={dashArray}
                />
              </g>
            );
          })}

          {/* 2. Red connecting segments */}
          {segmentPrimitives.map((prim, idx) => (
            <line
              key={`seg-${idx}`}
              x1={prim.from.x * safeWidth}
              y1={prim.from.y * safeHeight}
              x2={prim.to.x * safeWidth}
              y2={prim.to.y * safeHeight}
              stroke={OVERLAY_STYLE.segmentColor}
              strokeWidth={segmentWidth}
              strokeLinecap="round"
            />
          ))}

          {/* 3. Yellow landmark dots with amber border */}
          {dotPrimitives.map((prim, idx) => (
            <circle
              key={`dot-${idx}`}
              cx={prim.x * safeWidth}
              cy={prim.y * safeHeight}
              r={dotRadius}
              fill={OVERLAY_STYLE.dotFill}
              stroke={OVERLAY_STYLE.dotStroke}
              strokeWidth={dotStrokeWidth}
            />
          ))}
        </svg>
      ) : null}
    </div>
  );
}
