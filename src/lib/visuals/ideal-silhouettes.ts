import type { DeviationId, ViewType } from '../posture/types';

export type IdealSilhouetteKind = 'front' | 'back' | 'side_left' | 'side_right';

export type SvgLineCap = 'butt' | 'round' | 'square';
export type SvgLineJoin = 'miter' | 'round' | 'bevel';

export type SvgPrimitive =
  | {
      kind: 'path';
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      strokeDasharray?: string;
      strokeLinecap?: SvgLineCap;
      strokeLinejoin?: SvgLineJoin;
      opacity?: number;
    }
  | {
      kind: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      stroke: string;
      strokeWidth?: number;
      strokeDasharray?: string;
      strokeLinecap?: SvgLineCap;
      opacity?: number;
    }
  | {
      kind: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
    };

export interface IdealDiagramSpec {
  viewBox: '0 0 240 480';
  silhouetteKind: IdealSilhouetteKind;
  body: SvgPrimitive[];
  guides: SvgPrimitive[];
}

export const VIEWBOX_WIDTH = 240;
export const VIEWBOX_HEIGHT = 480;

export const IDEAL_PALETTE = {
  bodyFill: '#F1F5F9',
  bodyStroke: '#94A3B8',
  detailStroke: '#CBD5E1',
  guideColor: '#10B981',
  ringFill: '#FFFFFF',
  cardBg: '#F8FAFC',
} as const;

function roundCoord(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Mirror an X coordinate horizontally across the 240-wide SVG viewBox (x' = 240 - x).
 */
export function mirrorX(x: number): number {
  return roundCoord(VIEWBOX_WIDTH - x);
}

/**
 * Programmatically mirror an SVG path `d` string containing absolute M, L, C, Q, H, V, Z commands
 * via x' = 240 - x so rendered SVGs require zero SVG `transform` attributes.
 */
export function mirrorPathD(d: string): string {
  const tokens = d.match(/[MLCQHVZ]|-?\d*\.?\d+/g);
  if (!tokens) return d;

  const out: string[] = [];
  let cmd = '';
  let argIdx = 0;

  for (const token of tokens) {
    if (/^[MLCQHVZ]$/.test(token)) {
      cmd = token;
      argIdx = 0;
      out.push(token);
      continue;
    }

    const num = Number(token);
    if (cmd === 'M' || cmd === 'L' || cmd === 'C' || cmd === 'Q') {
      // Alternating x, y pairs
      const isX = argIdx % 2 === 0;
      out.push(String(isX ? mirrorX(num) : roundCoord(num)));
    } else if (cmd === 'H') {
      out.push(String(mirrorX(num)));
    } else {
      out.push(String(roundCoord(num)));
    }
    argIdx += 1;
  }

  return out.join(' ');
}

export function mirrorPrimitive(primitive: SvgPrimitive): SvgPrimitive {
  switch (primitive.kind) {
    case 'path':
      return { ...primitive, d: mirrorPathD(primitive.d) };
    case 'line':
      return {
        ...primitive,
        x1: mirrorX(primitive.x1),
        x2: mirrorX(primitive.x2),
      };
    case 'circle':
      return {
        ...primitive,
        cx: mirrorX(primitive.cx),
      };
  }
}

// ============================================================================
// Anatomical Reference Silhouettes (viewBox="0 0 240 480", centered at x=120)
// ============================================================================

const FRONT_BACK_OUTLINE_D = [
  'M 120 26',
  'C 134 26 142 36 142 52',
  'C 142 66 136 80 129 86',
  'C 129 94 131 100 138 103',
  'C 149 107 161 109 168 118',
  'C 175 128 177 158 178 190',
  'C 179 214 181 238 182 256',
  'C 185 266 184 282 178 286',
  'C 172 287 169 276 169 266',
  'C 168 260 167 256 166 254',
  'C 163 232 161 210 160 190',
  'C 158 172 155 156 152 146',
  'C 150 170 145 192 144 212',
  'C 144 226 153 238 154 256',
  'C 155 286 152 322 150 350',
  'C 152 374 151 408 147 434',
  'C 148 442 156 447 156 452',
  'C 156 455 136 455 134 452',
  'C 133 446 136 440 137 434',
  'C 134 408 132 376 134 350',
  'C 131 322 127 294 124 274',
  'C 122 271 118 271 116 274',
  'C 113 294 109 322 106 350',
  'C 108 376 106 408 103 434',
  'C 104 440 107 446 106 452',
  'C 104 455 84 455 84 452',
  'C 84 447 92 442 93 434',
  'C 89 408 88 374 90 350',
  'C 88 322 85 286 86 256',
  'C 87 238 96 226 96 212',
  'C 95 192 90 170 88 146',
  'C 85 156 82 172 80 190',
  'C 79 210 77 232 74 254',
  'C 73 256 72 260 71 266',
  'C 71 276 68 287 62 286',
  'C 56 282 55 266 58 256',
  'C 59 238 61 214 62 190',
  'C 63 158 65 128 72 118',
  'C 79 109 91 107 102 103',
  'C 109 100 111 94 111 86',
  'C 104 80 98 66 98 52',
  'C 98 36 106 26 120 26 Z',
].join(' ');

const FRONT_BODY: readonly SvgPrimitive[] = [
  {
    kind: 'path',
    d: FRONT_BACK_OUTLINE_D,
    fill: IDEAL_PALETTE.bodyFill,
    stroke: IDEAL_PALETTE.bodyStroke,
    strokeWidth: 1.5,
    strokeLinejoin: 'round',
  },
  // Subtle clavicles
  {
    kind: 'path',
    d: 'M 94 112 Q 108 117 118 115 M 122 115 Q 132 117 146 112',
    fill: 'none',
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  // Subtle ribcage / abdominal midline cue
  {
    kind: 'path',
    d: 'M 103 158 Q 120 164 137 158',
    fill: 'none',
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  // Subtle kneecap (patella) contours
  {
    kind: 'path',
    d: 'M 93 346 Q 98 342 103 346 M 137 346 Q 142 342 147 346',
    fill: 'none',
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
];

const BACK_BODY: readonly SvgPrimitive[] = [
  {
    kind: 'path',
    d: FRONT_BACK_OUTLINE_D,
    fill: IDEAL_PALETTE.bodyFill,
    stroke: IDEAL_PALETTE.bodyStroke,
    strokeWidth: 1.5,
    strokeLinejoin: 'round',
  },
  // Subtle occiput / rear hairline arc
  {
    kind: 'path',
    d: 'M 103 68 Q 120 75 137 68',
    fill: 'none',
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  // Subtle spinal midline & scapular contours
  {
    kind: 'line',
    x1: 120,
    y1: 106,
    x2: 120,
    y2: 236,
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  {
    kind: 'path',
    d: 'M 96 126 Q 107 144 111 162 M 144 126 Q 133 144 129 162',
    fill: 'none',
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  // Subtle popliteal creases behind knees
  {
    kind: 'line',
    x1: 93,
    y1: 350,
    x2: 103,
    y2: 350,
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
  {
    kind: 'line',
    x1: 137,
    y1: 350,
    x2: 147,
    y2: 350,
    stroke: IDEAL_PALETTE.detailStroke,
    strokeWidth: 1,
    strokeLinecap: 'round',
  },
];

// Subject facing LEFT (nose & toes toward x = 0), ideal anatomical landmarks on x = 120
const SIDE_LEFT_OUTLINE_D = [
  'M 120 26',
  'C 134 26 143 36 143 52',
  'C 143 65 138 75 133 82',
  'C 131 89 131 97 133 104',
  'C 138 112 144 126 145 148',
  'C 146 172 139 194 137 212',
  'C 136 226 147 238 147 256',
  'C 147 278 140 296 137 318',
  'C 135 332 132 342 132 352',
  'C 138 370 140 392 133 416',
  'C 131 424 131 432 134 440',
  'C 136 446 136 452 132 454',
  'L 86 454',
  'C 81 454 80 448 84 445',
  'C 92 441 102 438 108 432',
  'C 110 412 108 380 107 352',
  'C 106 344 104 338 105 330',
  'C 103 306 101 278 103 252',
  'C 103 234 104 218 103 200',
  'C 101 180 97 156 98 136',
  'C 99 122 104 112 110 105',
  'C 111 98 111 91 110 85',
  'C 104 85 98 82 98 76',
  'C 98 72 99 69 98 66',
  'C 95 64 93 62 95 58',
  'C 97 53 98 48 98 42',
  'C 99 31 108 26 120 26 Z',
].join(' ');

const SIDE_LEFT_ARM_D = [
  'M 122 114',
  'C 129 118 130 156 128 190',
  'C 127 216 124 240 122 260',
  'C 122 270 119 280 115 280',
  'C 111 279 111 268 113 258',
  'C 114 238 114 214 114 190',
  'C 113 158 114 126 118 114',
].join(' ');

const SIDE_LEFT_BODY: readonly SvgPrimitive[] = [
  {
    kind: 'path',
    d: SIDE_LEFT_OUTLINE_D,
    fill: IDEAL_PALETTE.bodyFill,
    stroke: IDEAL_PALETTE.bodyStroke,
    strokeWidth: 1.5,
    strokeLinejoin: 'round',
  },
  // Subtle side arm contour
  {
    kind: 'path',
    d: SIDE_LEFT_ARM_D,
    fill: '#E2E8F0',
    stroke: IDEAL_PALETTE.bodyStroke,
    strokeWidth: 1.15,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    opacity: 0.72,
  },
];

const SIDE_RIGHT_BODY: readonly SvgPrimitive[] = SIDE_LEFT_BODY.map(mirrorPrimitive);

function getBodyPrimitives(kind: IdealSilhouetteKind): SvgPrimitive[] {
  switch (kind) {
    case 'front':
      return FRONT_BODY.map((p) => ({ ...p }));
    case 'back':
      return BACK_BODY.map((p) => ({ ...p }));
    case 'side_left':
      return SIDE_LEFT_BODY.map((p) => ({ ...p }));
    case 'side_right':
      return SIDE_RIGHT_BODY.map((p) => ({ ...p }));
  }
}

// ============================================================================
// Ideal Emerald Guides & Hollow Joint Rings per Deviation
// ============================================================================

function dashedGuide(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  opacity = 0.85,
): SvgPrimitive {
  return {
    kind: 'line',
    x1,
    y1,
    x2,
    y2,
    stroke: IDEAL_PALETTE.guideColor,
    strokeWidth: 1.6,
    strokeDasharray: '5 4',
    strokeLinecap: 'round',
    opacity,
  };
}

function solidSegment(x1: number, y1: number, x2: number, y2: number): SvgPrimitive {
  return {
    kind: 'line',
    x1,
    y1,
    x2,
    y2,
    stroke: IDEAL_PALETTE.guideColor,
    strokeWidth: 2.2,
    strokeLinecap: 'round',
  };
}

function jointRing(cx: number, cy: number, r = 5): SvgPrimitive {
  return {
    kind: 'circle',
    cx,
    cy,
    r,
    fill: IDEAL_PALETTE.ringFill,
    stroke: IDEAL_PALETTE.guideColor,
    strokeWidth: 2.2,
  };
}

/**
 * Build emerald ideal alignment guides in the base coordinate space
 * (`front`, `back`, or `side_left`). When `side_right` is requested,
 * every guide primitive is mirrored via `mirrorPrimitive` (`x' = 240 - x`).
 */
function buildBaseGuides(
  deviationId: DeviationId,
  baseKind: 'front' | 'back' | 'side_left',
): SvgPrimitive[] {
  switch (deviationId) {
    case 'upper_body_rotation': {
      // Plumb alignment through shoulder, hip, and ankle (side view)
      if (baseKind === 'side_left') {
        return [
          dashedGuide(120, 20, 120, 462),
          solidSegment(120, 116, 120, 252),
          solidSegment(120, 252, 120, 434),
          jointRing(120, 116),
          jointRing(120, 252),
          jointRing(120, 434),
        ];
      }
      return [
        dashedGuide(120, 20, 120, 462),
        solidSegment(78, 116, 162, 116),
        solidSegment(98, 252, 142, 252),
        jointRing(78, 116),
        jointRing(162, 116),
        jointRing(98, 252),
        jointRing(142, 252),
      ];
    }

    case 'lower_body_rotation': {
      // Stacked feet / neutral pelvic rotation along plumb line (side view)
      if (baseKind === 'side_left') {
        return [
          dashedGuide(120, 20, 120, 462),
          dashedGuide(90, 434, 150, 434, 0.65),
          solidSegment(120, 252, 120, 434),
          jointRing(120, 252),
          jointRing(120, 434, 6),
          {
            kind: 'circle',
            cx: 120,
            cy: 434,
            r: 2.2,
            fill: IDEAL_PALETTE.guideColor,
            stroke: IDEAL_PALETTE.guideColor,
            strokeWidth: 1,
          },
        ];
      }
      return [
        dashedGuide(120, 20, 120, 462),
        solidSegment(98, 434, 142, 434),
        jointRing(98, 434),
        jointRing(142, 434),
      ];
    }

    case 'thoracic_misalignment': {
      // Centered vertical torso axis over mid-hip plumb line (front view)
      return [
        dashedGuide(120, 20, 120, 462),
        solidSegment(78, 116, 162, 116),
        solidSegment(98, 252, 142, 252),
        solidSegment(120, 116, 120, 252),
        jointRing(78, 116),
        jointRing(120, 116, 4.5),
        jointRing(162, 116),
        jointRing(98, 252),
        jointRing(120, 252, 4.5),
        jointRing(142, 252),
      ];
    }

    case 'head_tilt': {
      // Horizontal eye level & centered head midline (front view)
      return [
        dashedGuide(72, 54, 168, 54),
        dashedGuide(120, 22, 120, 96, 0.7),
        solidSegment(108, 54, 132, 54),
        jointRing(108, 54, 4.2),
        jointRing(132, 54, 4.2),
      ];
    }

    case 'rounded_shoulders': {
      // Natural straight hanging arms with open shoulders (front view)
      return [
        dashedGuide(72, 100, 72, 274, 0.65),
        dashedGuide(168, 100, 168, 274, 0.65),
        solidSegment(74, 116, 71, 190),
        solidSegment(71, 190, 68, 256),
        solidSegment(166, 116, 169, 190),
        solidSegment(169, 190, 172, 256),
        jointRing(74, 116, 4.8),
        jointRing(71, 190, 4.8),
        jointRing(68, 256, 4.5),
        jointRing(166, 116, 4.8),
        jointRing(169, 190, 4.8),
        jointRing(172, 256, 4.5),
      ];
    }

    case 'forward_head': {
      // Ear stacked directly above shoulder acromion on vertical plumb line (side view)
      return [
        dashedGuide(120, 20, 120, 462, 0.8),
        solidSegment(120, 58, 120, 116),
        jointRing(120, 58, 5.2),
        jointRing(120, 116, 5.2),
      ];
    }

    case 'shoulder_imbalance': {
      // Level shoulders centered on vertical spine midline (back view)
      return [
        dashedGuide(120, 20, 120, 462),
        dashedGuide(44, 116, 196, 116),
        solidSegment(78, 116, 162, 116),
        jointRing(78, 116, 5.2),
        jointRing(162, 116, 5.2),
      ];
    }

    case 'hip_imbalance': {
      // Level hips centered on vertical spine midline (back view)
      return [
        dashedGuide(120, 20, 120, 462),
        dashedGuide(52, 252, 188, 252),
        solidSegment(98, 252, 142, 252),
        jointRing(98, 252, 5.2),
        jointRing(142, 252, 5.2),
      ];
    }

    case 'knee_alignment': {
      // Collinear hip -> knee -> ankle plumb lines on both legs (front view)
      return [
        dashedGuide(98, 232, 98, 458, 0.75),
        dashedGuide(142, 232, 142, 458, 0.75),
        solidSegment(98, 252, 98, 350),
        solidSegment(98, 350, 98, 434),
        solidSegment(142, 252, 142, 350),
        solidSegment(142, 350, 142, 434),
        jointRing(98, 252, 4.8),
        jointRing(98, 350, 4.8),
        jointRing(98, 434, 4.8),
        jointRing(142, 252, 4.8),
        jointRing(142, 350, 4.8),
        jointRing(142, 434, 4.8),
      ];
    }

    case 'swayback_posture': {
      // Stacked shoulder -> hip -> ankle along vertical plumb line (side view)
      return [
        dashedGuide(120, 20, 120, 462),
        solidSegment(120, 116, 120, 252),
        solidSegment(120, 252, 120, 434),
        jointRing(120, 116, 5.2),
        jointRing(120, 252, 5.2),
        jointRing(120, 434, 5.2),
      ];
    }
  }
}

export function resolveSilhouetteKind(primaryView: ViewType): IdealSilhouetteKind {
  switch (primaryView) {
    case 'front':
      return 'front';
    case 'back':
      return 'back';
    case 'left_side':
      return 'side_left';
    case 'right_side':
      return 'side_right';
  }
}

/**
 * Return pure SVG primitive specifications (`path`, `line`, `circle` only; zero `transform`)
 * for the ideal anatomical reference diagram matching `deviationId` and `primaryView`.
 * Both DOM `<IdealPostureSvg>` and `@react-pdf/renderer` `<Svg>` consume this spec directly.
 */
export function getIdealDiagramSpec(
  deviationId: DeviationId,
  primaryView: ViewType,
): IdealDiagramSpec {
  const silhouetteKind = resolveSilhouetteKind(primaryView);
  const body = getBodyPrimitives(silhouetteKind);

  if (silhouetteKind === 'side_right') {
    const baseGuides = buildBaseGuides(deviationId, 'side_left');
    return {
      viewBox: '0 0 240 480',
      silhouetteKind,
      body,
      guides: baseGuides.map(mirrorPrimitive),
    };
  }

  return {
    viewBox: '0 0 240 480',
    silhouetteKind,
    body,
    guides: buildBaseGuides(deviationId, silhouetteKind),
  };
}
