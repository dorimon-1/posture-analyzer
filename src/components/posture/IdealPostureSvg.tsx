import type { DeviationId, ViewType } from '../../lib/posture/types';
import {
  getIdealDiagramSpec,
  type SvgPrimitive,
} from '../../lib/visuals/ideal-silhouettes';

export interface IdealPostureSvgProps {
  deviationId: DeviationId;
  primaryView: ViewType;
  className?: string;
  label?: string;
}

const VIEW_LABELS: Record<ViewType, string> = {
  front: 'front view',
  back: 'back view',
  left_side: 'left side view',
  right_side: 'right side view',
};

function renderPrimitive(prim: SvgPrimitive, key: string) {
  switch (prim.kind) {
    case 'path':
      return (
        <path
          key={key}
          d={prim.d}
          fill={prim.fill ?? 'none'}
          stroke={prim.stroke}
          strokeWidth={prim.strokeWidth}
          strokeDasharray={prim.strokeDasharray}
          strokeLinecap={prim.strokeLinecap}
          strokeLinejoin={prim.strokeLinejoin}
          opacity={prim.opacity}
        />
      );
    case 'line':
      return (
        <line
          key={key}
          x1={prim.x1}
          y1={prim.y1}
          x2={prim.x2}
          y2={prim.y2}
          stroke={prim.stroke}
          strokeWidth={prim.strokeWidth}
          strokeDasharray={prim.strokeDasharray}
          strokeLinecap={prim.strokeLinecap}
          opacity={prim.opacity}
        />
      );
    case 'circle':
      return (
        <circle
          key={key}
          cx={prim.cx}
          cy={prim.cy}
          r={prim.r}
          fill={prim.fill ?? 'none'}
          stroke={prim.stroke}
          strokeWidth={prim.strokeWidth}
          opacity={prim.opacity}
        />
      );
  }
}

export function IdealPostureSvg({
  deviationId,
  primaryView,
  className = '',
  label,
}: IdealPostureSvgProps) {
  const spec = getIdealDiagramSpec(deviationId, primaryView);
  const ariaLabel =
    label ?? `Ideal posture alignment diagram (${deviationId.replaceAll('_', ' ')}, ${VIEW_LABELS[primaryView]})`;

  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-[#F8FAFC] p-3 ${className}`.trim()}
    >
      <svg
        viewBox={spec.viewBox}
        role="img"
        aria-label={ariaLabel}
        className="h-full w-full max-w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <g data-layer="body">
          {spec.body.map((prim, idx) => renderPrimitive(prim, `body-${idx}`))}
        </g>
        <g data-layer="guides">
          {spec.guides.map((prim, idx) => renderPrimitive(prim, `guide-${idx}`))}
        </g>
      </svg>
    </div>
  );
}
