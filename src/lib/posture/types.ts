export type ViewType = 'front' | 'left_side' | 'right_side' | 'back';

export const VIEW_TYPES = ['front', 'left_side', 'right_side', 'back'] as const satisfies readonly ViewType[];

export type LandmarkIndex =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28
  | 29
  | 30
  | 31
  | 32;

export type Severity = 'normal' | 'mild' | 'moderate' | 'severe';

export type DeviationId =
  | 'upper_body_rotation'
  | 'lower_body_rotation'
  | 'thoracic_misalignment'
  | 'head_tilt'
  | 'rounded_shoulders'
  | 'forward_head'
  | 'shoulder_imbalance'
  | 'hip_imbalance'
  | 'knee_alignment'
  | 'swayback_posture';

export const CANONICAL_DEVIATION_IDS = [
  'upper_body_rotation',
  'lower_body_rotation',
  'thoracic_misalignment',
  'head_tilt',
  'rounded_shoulders',
  'forward_head',
  'shoulder_imbalance',
  'hip_imbalance',
  'knee_alignment',
  'swayback_posture',
] as const satisfies readonly DeviationId[];

export interface NormalizedPoint {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface ManualOverride {
  x: number;
  y: number;
}

export interface BlurBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type FrontBlurStyle = 'full_face' | 'eye_strip';

export interface ViewPoseRecord {
  view: ViewType;
  imageWidth: number;
  imageHeight: number;
  flippedHorizontal?: boolean;
  autoLandmarks: NormalizedPoint[];
  worldLandmarks: WorldPoint[];
  manualOverrides?: Partial<Record<LandmarkIndex, ManualOverride>>;
  faceBlurBox?: BlurBox | null;
}

export type OverlayPrimitive =
  | { kind: 'dashed_vline'; x: number; y1?: number; y2?: number }
  | { kind: 'dashed_hline'; y: number; x1?: number; x2?: number }
  | { kind: 'segment'; from: { x: number; y: number }; to: { x: number; y: number } }
  | { kind: 'dot'; x: number; y: number; landmarkIndex?: LandmarkIndex };

export interface DeviationResult {
  id: DeviationId;
  orderIndex: number;
  title: string;
  severity: Severity;
  detected: boolean;
  direction: string;
  metricDeg: number;
  absMetricDeg: number;
  secondaryMetrics: Record<string, number> | null;
  weight: number;
  deduction: number;
  findingText: string;
  primaryView: ViewType;
  overlays: OverlayPrimitive[];
  warnings: string[];
  usedManualOverrides: boolean;
}

export interface PostureAnalysisResult {
  score: number;
  deviationsCount: number;
  estimatedCameraRollDeg: number | null;
  globalWarnings: string[];
  deviations: DeviationResult[];
  analysisVersion: string;
}

export interface ViewValidationIssue {
  code: string;
  message: string;
}

export interface ViewValidationResult {
  valid: boolean;
  blockingErrors: ViewValidationIssue[];
  warnings: ViewValidationIssue[];
  suggestedSwapView: ViewType | null;
}

export const DRAGGABLE_LANDMARKS_BY_VIEW: Record<ViewType, readonly LandmarkIndex[]> = {
  front: [2, 5, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28],
  back: [11, 12, 23, 24, 25, 26, 27, 28],
  left_side: [7, 11, 23, 25, 27, 28],
  right_side: [8, 12, 24, 26, 28, 27],
} as const;
