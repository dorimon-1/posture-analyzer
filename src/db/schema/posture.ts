import {
  pgTable,
  uuid,
  text,
  timestamp,
  real,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import type {
  BlurBox,
  DeviationId,
  LandmarkIndex,
  ManualOverride,
  NormalizedPoint,
  OverlayPrimitive,
  Severity,
  ViewType,
  WorldPoint,
} from '@/lib/posture/types';

export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    label: text('label'),
    notes: text('notes'),
    takenAt: timestamp('taken_at', { withTimezone: true }).notNull().defaultNow(),
    overallScore: real('overall_score').notNull(),
    deviationsCount: integer('deviations_count').notNull(),
    estimatedCameraRollDeg: real('estimated_camera_roll_deg'),
    globalWarnings: jsonb('global_warnings').$type<string[]>().notNull().default([]),
    faceBlurApplied: boolean('face_blur_applied').notNull().default(true),
    analysisVersion: text('analysis_version').notNull().default('1.0'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('assessments_user_taken_idx').on(table.userId, table.takenAt.desc())],
);

export const assessmentViews = pgTable(
  'assessment_views',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    view: text('view').$type<ViewType>().notNull(),
    blobPathname: text('blob_pathname').notNull(),
    blobByteSize: integer('blob_byte_size').notNull(),
    imageWidth: integer('image_width').notNull(),
    imageHeight: integer('image_height').notNull(),
    flippedHorizontal: boolean('flipped_horizontal').notNull().default(false),
    autoLandmarks: jsonb('auto_landmarks').$type<NormalizedPoint[]>().notNull(),
    worldLandmarks: jsonb('world_landmarks').$type<WorldPoint[]>().notNull(),
    manualOverrides: jsonb('manual_overrides')
      .$type<Partial<Record<LandmarkIndex, ManualOverride>>>()
      .notNull()
      .default({}),
    faceBlurBox: jsonb('face_blur_box').$type<BlurBox | null>(),
    validationWarnings: jsonb('validation_warnings').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('assessment_views_assessment_view_uq').on(table.assessmentId, table.view),
  ],
);

export const assessmentDeviations = pgTable(
  'assessment_deviations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    assessmentId: uuid('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    deviationId: text('deviation_id').$type<DeviationId>().notNull(),
    orderIndex: integer('order_index').notNull(),
    title: text('title').notNull(),
    severity: text('severity').$type<Severity>().notNull(),
    detected: boolean('detected').notNull(),
    direction: text('direction').notNull(),
    metricDeg: real('metric_deg').notNull(),
    absMetricDeg: real('abs_metric_deg').notNull(),
    secondaryMetrics: jsonb('secondary_metrics').$type<Record<string, number> | null>(),
    deduction: real('deduction').notNull(),
    findingText: text('finding_text').notNull(),
    primaryView: text('primary_view').$type<ViewType>().notNull(),
    overlays: jsonb('overlays').$type<OverlayPrimitive[]>().notNull(),
    warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
    usedManualOverrides: boolean('used_manual_overrides').notNull().default(false),
  },
  (table) => [
    uniqueIndex('assessment_deviations_assessment_dev_uq').on(
      table.assessmentId,
      table.deviationId,
    ),
  ],
);
