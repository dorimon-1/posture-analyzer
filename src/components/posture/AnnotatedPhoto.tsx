import { remapOverlaysToCrop, type BodyCropRect } from '../../lib/posture/body-crop';
import { OVERLAY_STYLE } from '../../lib/posture/overlays';
import type { OverlayPrimitive } from '../../lib/posture/types';

export interface AnnotatedPhotoProps {
  src: string;
  alt: string;
  imageWidth: number;
  imageHeight: number;
  overlays: OverlayPrimitive[];
  showOverlays?: boolean;
  cropRect?: BodyCropRect | null;
  className?: string;
}

export function AnnotatedPhoto({
  src,
  alt,
  imageWidth,
  imageHeight,
  overlays,
  showOverlays = true,
  cropRect = null,
  className = '',
}: AnnotatedPhotoProps) {
  const safeWidth = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 900;
  const safeHeight = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 1200;

  const activeCrop =
    cropRect &&
    Number.isFinite(cropRect.x) &&
    Number.isFinite(cropRect.y) &&
    Number.isFinite(cropRect.w) &&
    Number.isFinite(cropRect.h) &&
    Number.isFinite(cropRect.pixelW) &&
    Number.isFinite(cropRect.pixelH) &&
    cropRect.w > 0 &&
    cropRect.h > 0 &&
    cropRect.pixelW > 0 &&
    cropRect.pixelH > 0
      ? cropRect
      : null;

  const viewWidth = activeCrop ? activeCrop.pixelW : safeWidth;
  const viewHeight = activeCrop ? activeCrop.pixelH : safeHeight;
  const effectiveOverlays = activeCrop ? remapOverlaysToCrop(overlays, activeCrop) : overlays;

  const scale = Math.max(viewHeight, 1) / 1000;

  const dashLen = 6 * scale;
  const dashArray = `${dashLen} ${dashLen}`;
  const dashWidth = 2 * scale;
  const segmentWidth = 2.5 * scale;
  const dotRadius = 5 * scale;
  const dotStrokeWidth = 1.5 * scale;

  const dashedPrimitives = effectiveOverlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dashed_vline' | 'dashed_hline' }> =>
      p.kind === 'dashed_vline' || p.kind === 'dashed_hline',
  );
  const segmentPrimitives = effectiveOverlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'segment' }> => p.kind === 'segment',
  );
  const dotPrimitives = effectiveOverlays.filter(
    (p): p is Extract<OverlayPrimitive, { kind: 'dot' }> => p.kind === 'dot',
  );

  const croppedImgStyle = activeCrop
    ? ({
        position: 'absolute',
        maxWidth: 'none',
        width: `${(100 / activeCrop.w).toFixed(4)}%`,
        height: `${(100 / activeCrop.h).toFixed(4)}%`,
        left: `${((-activeCrop.x / activeCrop.w) * 100).toFixed(4)}%`,
        top: `${((-activeCrop.y / activeCrop.h) * 100).toFixed(4)}%`,
      } as const)
    : undefined;

  return (
    <div
      dir="ltr"
      className={`relative overflow-hidden rounded-xl bg-slate-900/5 ${className}`.trim()}
      style={{ aspectRatio: `${viewWidth} / ${viewHeight}` }}
    >
      {/* Plain <img> intentionally used instead of next/image to consume 0 Vercel Image Optimization quota */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        width={safeWidth}
        height={safeHeight}
        draggable={false}
        style={croppedImgStyle}
        className={
          activeCrop
            ? 'block select-none object-fill'
            : 'block h-full w-full select-none object-fill'
        }
      />

      {showOverlays && effectiveOverlays.length > 0 ? (
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
        >
          {/* 1. Alternating dark + white dashed plumb/level guides for contrast on any background */}
          {dashedPrimitives.map((prim, idx) => {
            const coords =
              prim.kind === 'dashed_vline'
                ? {
                    x1: prim.x * viewWidth,
                    y1: (prim.y1 ?? 0) * viewHeight,
                    x2: prim.x * viewWidth,
                    y2: (prim.y2 ?? 1) * viewHeight,
                  }
                : {
                    x1: (prim.x1 ?? 0) * viewWidth,
                    y1: prim.y * viewHeight,
                    x2: (prim.x2 ?? 1) * viewWidth,
                    y2: prim.y * viewHeight,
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
              x1={prim.from.x * viewWidth}
              y1={prim.from.y * viewHeight}
              x2={prim.to.x * viewWidth}
              y2={prim.to.y * viewHeight}
              stroke={OVERLAY_STYLE.segmentColor}
              strokeWidth={segmentWidth}
              strokeLinecap="round"
            />
          ))}

          {/* 3. Yellow landmark dots with amber border */}
          {dotPrimitives.map((prim, idx) => (
            <circle
              key={`dot-${idx}`}
              cx={prim.x * viewWidth}
              cy={prim.y * viewHeight}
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
