import { z } from 'zod';
import type { AssessmentComparison } from '@/lib/posture/compare';
import type {
  BlurBox,
  DeviationResult,
  LandmarkIndex,
  ManualOverride,
  NormalizedPoint,
  ViewPoseRecord,
  ViewType,
  WorldPoint,
} from '@/lib/posture/types';

const emptyToUndefined = (value: unknown): unknown => {
  if (value === '' || value === null || value === undefined) {
    return undefined;
  }
  return value;
};

export const uuidParamSchema = z.string().uuid();

export const viewTypeSchema = z.enum(['front', 'left_side', 'right_side', 'back']);

export const assessmentSortSchema = z.enum([
  'date_desc',
  'date_asc',
  'score_desc',
  'score_asc',
]);

export type AssessmentSort = z.infer<typeof assessmentSortSchema>;

export const landmarkIndexKeySchema = z.string().regex(/^(?:[0-9]|[12][0-9]|3[0-2])$/, {
  message: 'Landmark index must be an integer between 0 and 32',
});

export const normalizedPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  visibility: z.number().finite().min(0).max(1).optional(),
});

export const worldPointSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  visibility: z.number().finite().min(0).max(1).optional(),
});

export const manualOverrideSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
});

export const manualOverridesSchema = z.record(landmarkIndexKeySchema, manualOverrideSchema);

export const blurBoxSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  w: z.number().finite().min(0).max(1),
  h: z.number().finite().min(0).max(1),
});

export const viewUploadInputSchema = z.object({
  view: viewTypeSchema.optional(),
  blobPathname: z.string().min(1).max(512),
  blobByteSize: z.number().int().positive().max(10 * 1024 * 1024),
  imageWidth: z.number().int().positive().max(20000),
  imageHeight: z.number().int().positive().max(20000),
  flippedHorizontal: z.boolean().optional().default(false),
  autoLandmarks: z.array(normalizedPointSchema).length(33),
  worldLandmarks: z.array(worldPointSchema).length(33),
  manualOverrides: manualOverridesSchema.optional().default({}),
  faceBlurBox: blurBoxSchema.nullable().optional().default(null),
  validationWarnings: z.array(z.string().max(500)).max(50).optional().default([]),
});

const isoDateTimeSchema = z.iso.datetime({ offset: true });

export const createAssessmentSchema = z
  .object({
    label: z.string().trim().max(120).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    takenAt: isoDateTimeSchema.optional(),
    faceBlurApplied: z.boolean().optional().default(true),
    views: z.object({
      front: viewUploadInputSchema,
      left_side: viewUploadInputSchema,
      right_side: viewUploadInputSchema,
      back: viewUploadInputSchema,
    }),
  })
  .superRefine((data, ctx) => {
    const viewKeys: readonly ViewType[] = ['front', 'left_side', 'right_side', 'back'];
    for (const key of viewKeys) {
      const provided = data.views[key].view;
      if (provided !== undefined && provided !== key) {
        ctx.addIssue({
          code: 'custom',
          path: ['views', key, 'view'],
          message: `View field '${provided}' does not match slot '${key}'`,
        });
      }
    }
  });

export const manualOverridesByViewSchema = z
  .object({
    front: manualOverridesSchema.optional(),
    left_side: manualOverridesSchema.optional(),
    right_side: manualOverridesSchema.optional(),
    back: manualOverridesSchema.optional(),
  })
  .strict();

export const patchAssessmentSchema = z.object({
  label: z.string().trim().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  takenAt: isoDateTimeSchema.optional(),
  manualOverridesByView: manualOverridesByViewSchema.optional(),
});

export const listAssessmentsQuerySchema = z.object({
  sort: z
    .preprocess(emptyToUndefined, assessmentSortSchema.optional())
    .transform((v) => v ?? ('date_desc' as const)),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
  minScore: z.preprocess(emptyToUndefined, z.coerce.number().finite().min(0).max(100).optional()),
  maxScore: z.preprocess(emptyToUndefined, z.coerce.number().finite().min(0).max(100).optional()),
  limit: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100).optional())
    .transform((v) => v ?? 20),
  offset: z
    .preprocess(emptyToUndefined, z.coerce.number().int().min(0).optional())
    .transform((v) => v ?? 0),
});

export const compareQuerySchema = z.object({
  a: uuidParamSchema,
  b: uuidParamSchema,
});

export interface ViewUploadInput {
  view?: ViewType;
  blobPathname: string;
  blobByteSize: number;
  imageWidth: number;
  imageHeight: number;
  flippedHorizontal?: boolean;
  autoLandmarks: NormalizedPoint[];
  worldLandmarks: WorldPoint[];
  manualOverrides?: Partial<Record<LandmarkIndex, ManualOverride>>;
  faceBlurBox?: BlurBox | null;
  validationWarnings?: string[];
}

export interface CreateAssessmentInput {
  label?: string | null;
  notes?: string | null;
  takenAt?: string;
  faceBlurApplied?: boolean;
  views: Record<ViewType, ViewUploadInput>;
}

export interface PatchAssessmentInput {
  label?: string | null;
  notes?: string | null;
  takenAt?: string;
  manualOverridesByView?: Partial<
    Record<ViewType, Partial<Record<LandmarkIndex, ManualOverride>>>
  >;
}

export interface ListAssessmentsQuery {
  sort?: AssessmentSort;
  search?: string;
  minScore?: number;
  maxScore?: number;
  limit?: number;
  offset?: number;
}

export type ParsedListAssessmentsQuery = z.output<typeof listAssessmentsQuerySchema>;

export interface TrendPoint {
  id: string;
  takenAt: string;
  label: string | null;
  overallScore: number;
  deviationsCount: number;
}

export interface AssessmentSummary extends TrendPoint {
  notes: string | null;
  frontThumbnailUrl: string;
}

export interface AssessmentViewDto extends ViewPoseRecord {
  blobPathname: string;
  blobByteSize: number;
  photoUrl: string;
  photoProxyUrl: string;
  validationWarnings: string[];
}

export interface AssessmentDetail {
  id: string;
  label: string | null;
  notes: string | null;
  takenAt: string;
  overallScore: number;
  deviationsCount: number;
  estimatedCameraRollDeg: number | null;
  globalWarnings: string[];
  faceBlurApplied: boolean;
  views: Record<ViewType, AssessmentViewDto>;
  deviations: DeviationResult[];
}

export interface ListAssessmentsResult {
  items: AssessmentSummary[];
  total: number;
  trend: TrendPoint[];
}

export interface CompareAssessmentsResult {
  baseline: AssessmentDetail;
  followUp: AssessmentDetail;
  comparison: AssessmentComparison;
}

export function normalizeManualOverridesRecord(
  raw: Record<string, ManualOverride> | Partial<Record<LandmarkIndex, ManualOverride>> | null | undefined,
): Partial<Record<LandmarkIndex, ManualOverride>> {
  const result: Partial<Record<LandmarkIndex, ManualOverride>> = {};
  if (!raw) return result;
  for (const [key, val] of Object.entries(raw)) {
    if (!val) continue;
    const idx = Number(key);
    if (Number.isInteger(idx) && idx >= 0 && idx <= 32) {
      result[idx as LandmarkIndex] = { x: val.x, y: val.y };
    }
  }
  return result;
}
