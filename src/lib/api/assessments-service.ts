import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { assessmentDeviations, assessments, assessmentViews } from '@/db/schema';
import { analyzePosture } from '@/lib/posture/analyze';
import { compareAssessments } from '@/lib/posture/compare';
import { DEVIATION_WEIGHTS } from '@/lib/posture/thresholds';
import {
  VIEW_TYPES,
  type DeviationResult,
  type ViewPoseRecord,
  type ViewType,
} from '@/lib/posture/types';
import {
  validateUserBlobPathname,
  type BlobStorage,
  type BlobStreamResult,
} from '@/lib/storage/blob-storage';
import {
  createAssessmentSchema,
  listAssessmentsQuerySchema,
  normalizeManualOverridesRecord,
  patchAssessmentSchema,
  type AssessmentDetail,
  type AssessmentSummary,
  type AssessmentViewDto,
  type CompareAssessmentsResult,
  type CreateAssessmentInput,
  type ListAssessmentsQuery,
  type ListAssessmentsResult,
  type PatchAssessmentInput,
  type TrendPoint,
} from './assessment-schemas';

export type {
  AssessmentDetail,
  AssessmentSummary,
  AssessmentViewDto,
  CompareAssessmentsResult,
  CreateAssessmentInput,
  ListAssessmentsQuery,
  ListAssessmentsResult,
  PatchAssessmentInput,
  TrendPoint,
};

export class ForbiddenError extends Error {
  readonly status = 403;

  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends Error {
  readonly status = 404;

  constructor(message = 'Not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

type AssessmentRow = typeof assessments.$inferSelect;
type AssessmentViewRow = typeof assessmentViews.$inferSelect;
type AssessmentDeviationRow = typeof assessmentDeviations.$inferSelect;

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function buildPhotoProxyUrl(assessmentId: string, view: ViewType): string {
  return `/api/assessments/${assessmentId}/photos/${view}`;
}

function mapDeviationRowToDto(row: AssessmentDeviationRow): DeviationResult {
  return {
    id: row.deviationId,
    orderIndex: row.orderIndex,
    title: row.title,
    severity: row.severity,
    detected: row.detected,
    direction: row.direction,
    metricDeg: row.metricDeg,
    absMetricDeg: row.absMetricDeg,
    secondaryMetrics: row.secondaryMetrics ?? null,
    weight: DEVIATION_WEIGHTS[row.deviationId],
    deduction: row.deduction,
    findingText: row.findingText,
    primaryView: row.primaryView,
    overlays: row.overlays,
    warnings: row.warnings ?? [],
    usedManualOverrides: row.usedManualOverrides,
  };
}

function viewRowToPoseRecord(row: AssessmentViewRow): ViewPoseRecord {
  return {
    view: row.view,
    imageWidth: row.imageWidth,
    imageHeight: row.imageHeight,
    flippedHorizontal: row.flippedHorizontal,
    autoLandmarks: row.autoLandmarks,
    worldLandmarks: row.worldLandmarks,
    manualOverrides: normalizeManualOverridesRecord(row.manualOverrides),
    faceBlurBox: row.faceBlurBox ?? null,
  };
}

export function createAssessmentsService(db: AppDatabase, storage: BlobStorage) {
  async function resolvePhotoUrl(
    assessmentId: string,
    view: ViewType,
    blobPathname: string,
  ): Promise<string> {
    if (storage.driver === 'vercel') {
      return storage.getSignedReadUrl(blobPathname);
    }
    return buildPhotoProxyUrl(assessmentId, view);
  }

  async function assembleAssessmentDetail(
    assessmentRow: AssessmentRow,
    viewRows: AssessmentViewRow[],
    deviationRows: AssessmentDeviationRow[],
  ): Promise<AssessmentDetail> {
    const viewRowByType = new Map<ViewType, AssessmentViewRow>(
      viewRows.map((row) => [row.view, row]),
    );

    const viewEntries = await Promise.all(
      VIEW_TYPES.map(async (viewType): Promise<[ViewType, AssessmentViewDto]> => {
        const row = viewRowByType.get(viewType);
        if (!row) {
          throw new Error(`Assessment ${assessmentRow.id} is missing required view '${viewType}'`);
        }
        const photoProxyUrl = buildPhotoProxyUrl(assessmentRow.id, viewType);
        const photoUrl = await resolvePhotoUrl(assessmentRow.id, viewType, row.blobPathname);
        return [
          viewType,
          {
            view: row.view,
            imageWidth: row.imageWidth,
            imageHeight: row.imageHeight,
            flippedHorizontal: row.flippedHorizontal,
            autoLandmarks: row.autoLandmarks,
            worldLandmarks: row.worldLandmarks,
            manualOverrides: normalizeManualOverridesRecord(row.manualOverrides),
            faceBlurBox: row.faceBlurBox ?? null,
            blobPathname: row.blobPathname,
            blobByteSize: row.blobByteSize,
            photoUrl,
            photoProxyUrl,
            validationWarnings: row.validationWarnings ?? [],
          },
        ];
      }),
    );

    const views = Object.fromEntries(viewEntries) as Record<ViewType, AssessmentViewDto>;
    const sortedDeviations = [...deviationRows]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map(mapDeviationRowToDto);

    return {
      id: assessmentRow.id,
      label: assessmentRow.label ?? null,
      notes: assessmentRow.notes ?? null,
      takenAt: assessmentRow.takenAt.toISOString(),
      overallScore: assessmentRow.overallScore,
      deviationsCount: assessmentRow.deviationsCount,
      estimatedCameraRollDeg: assessmentRow.estimatedCameraRollDeg ?? null,
      globalWarnings: assessmentRow.globalWarnings ?? [],
      faceBlurApplied: assessmentRow.faceBlurApplied,
      views,
      deviations: sortedDeviations,
    };
  }

  async function createForUser(
    userId: string,
    rawInput: CreateAssessmentInput,
  ): Promise<AssessmentDetail> {
    const parsed = createAssessmentSchema.parse(rawInput);

    for (const viewType of VIEW_TYPES) {
      const pathname = parsed.views[viewType].blobPathname;
      if (!validateUserBlobPathname(userId, pathname)) {
        throw new ForbiddenError(`Invalid or forbidden blob pathname for view '${viewType}'`);
      }
    }

    const poseViews = {} as Record<ViewType, ViewPoseRecord>;
    for (const viewType of VIEW_TYPES) {
      const v = parsed.views[viewType];
      poseViews[viewType] = {
        view: viewType,
        imageWidth: v.imageWidth,
        imageHeight: v.imageHeight,
        flippedHorizontal: v.flippedHorizontal,
        autoLandmarks: v.autoLandmarks,
        worldLandmarks: v.worldLandmarks,
        manualOverrides: normalizeManualOverridesRecord(v.manualOverrides),
        faceBlurBox: v.faceBlurBox ?? null,
      };
    }

    // Authoritative server-side biomechanical analysis (ignores any client-supplied score)
    const analysis = analyzePosture(poseViews);
    const now = new Date();
    const takenAt = parsed.takenAt ? new Date(parsed.takenAt) : now;

    const { createdAssessment, createdViews, createdDeviations } = await db.transaction(
      async (tx) => {
        const [insertedAssessment] = await tx
          .insert(assessments)
          .values({
            userId,
            label: parsed.label ?? null,
            notes: parsed.notes ?? null,
            takenAt,
            overallScore: analysis.score,
            deviationsCount: analysis.deviationsCount,
            estimatedCameraRollDeg: analysis.estimatedCameraRollDeg,
            globalWarnings: analysis.globalWarnings,
            faceBlurApplied: parsed.faceBlurApplied,
            analysisVersion: analysis.analysisVersion,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        const viewValues = VIEW_TYPES.map((viewType) => {
          const v = parsed.views[viewType];
          return {
            assessmentId: insertedAssessment.id,
            view: viewType,
            blobPathname: v.blobPathname,
            blobByteSize: v.blobByteSize,
            imageWidth: v.imageWidth,
            imageHeight: v.imageHeight,
            flippedHorizontal: v.flippedHorizontal,
            autoLandmarks: v.autoLandmarks,
            worldLandmarks: v.worldLandmarks,
            manualOverrides: normalizeManualOverridesRecord(v.manualOverrides),
            faceBlurBox: v.faceBlurBox ?? null,
            validationWarnings: v.validationWarnings,
            createdAt: now,
            updatedAt: now,
          };
        });

        const insertedViews = await tx.insert(assessmentViews).values(viewValues).returning();

        const deviationValues = analysis.deviations.map((d) => ({
          assessmentId: insertedAssessment.id,
          deviationId: d.id,
          orderIndex: d.orderIndex,
          title: d.title,
          severity: d.severity,
          detected: d.detected,
          direction: d.direction,
          metricDeg: d.metricDeg,
          absMetricDeg: d.absMetricDeg,
          secondaryMetrics: d.secondaryMetrics,
          deduction: d.deduction,
          findingText: d.findingText,
          primaryView: d.primaryView,
          overlays: d.overlays,
          warnings: d.warnings,
          usedManualOverrides: d.usedManualOverrides,
        }));

        const insertedDeviations = await tx
          .insert(assessmentDeviations)
          .values(deviationValues)
          .returning();

        return {
          createdAssessment: insertedAssessment,
          createdViews: insertedViews,
          createdDeviations: insertedDeviations,
        };
      },
    );

    return assembleAssessmentDetail(createdAssessment, createdViews, createdDeviations);
  }

  async function listForUser(
    userId: string,
    rawQuery?: ListAssessmentsQuery,
  ): Promise<ListAssessmentsResult> {
    const query = listAssessmentsQuerySchema.parse(rawQuery ?? {});

    // Full lightweight trend array ordered chronologically (takenAt ASC)
    const trendRows = await db
      .select({
        id: assessments.id,
        takenAt: assessments.takenAt,
        label: assessments.label,
        overallScore: assessments.overallScore,
        deviationsCount: assessments.deviationsCount,
      })
      .from(assessments)
      .where(eq(assessments.userId, userId))
      .orderBy(asc(assessments.takenAt), asc(assessments.createdAt));

    const trend: TrendPoint[] = trendRows.map((row) => ({
      id: row.id,
      takenAt: row.takenAt.toISOString(),
      label: row.label ?? null,
      overallScore: row.overallScore,
      deviationsCount: row.deviationsCount,
    }));

    const conditions: SQL[] = [eq(assessments.userId, userId)];
    if (query.search) {
      const pattern = `%${escapeIlikePattern(query.search)}%`;
      const searchCond = or(ilike(assessments.label, pattern), ilike(assessments.notes, pattern));
      if (searchCond) {
        conditions.push(searchCond);
      }
    }
    if (query.minScore !== undefined) {
      conditions.push(gte(assessments.overallScore, query.minScore));
    }
    if (query.maxScore !== undefined) {
      conditions.push(lte(assessments.overallScore, query.maxScore));
    }

    const whereClause = and(...conditions);

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(assessments)
      .where(whereClause);
    const total = countRow?.count ?? 0;

    const orderByClauses = (() => {
      switch (query.sort) {
        case 'date_asc':
          return [asc(assessments.takenAt), asc(assessments.createdAt)];
        case 'score_desc':
          return [desc(assessments.overallScore), desc(assessments.takenAt)];
        case 'score_asc':
          return [asc(assessments.overallScore), desc(assessments.takenAt)];
        case 'date_desc':
        default:
          return [desc(assessments.takenAt), desc(assessments.createdAt)];
      }
    })();

    const pageRows = await db
      .select({
        id: assessments.id,
        takenAt: assessments.takenAt,
        label: assessments.label,
        notes: assessments.notes,
        overallScore: assessments.overallScore,
        deviationsCount: assessments.deviationsCount,
      })
      .from(assessments)
      .where(whereClause)
      .orderBy(...orderByClauses)
      .limit(query.limit)
      .offset(query.offset);

    const frontPathnameByAssessmentId = new Map<string, string>();
    if (pageRows.length > 0) {
      const pageIds = pageRows.map((r) => r.id);
      const frontViews = await db
        .select({
          assessmentId: assessmentViews.assessmentId,
          blobPathname: assessmentViews.blobPathname,
        })
        .from(assessmentViews)
        .where(
          and(
            inArray(assessmentViews.assessmentId, pageIds),
            eq(assessmentViews.view, 'front'),
          ),
        );
      for (const fv of frontViews) {
        frontPathnameByAssessmentId.set(fv.assessmentId, fv.blobPathname);
      }
    }

    const items: AssessmentSummary[] = await Promise.all(
      pageRows.map(async (row) => {
        const frontPathname = frontPathnameByAssessmentId.get(row.id);
        const frontThumbnailUrl = frontPathname
          ? await resolvePhotoUrl(row.id, 'front', frontPathname)
          : buildPhotoProxyUrl(row.id, 'front');
        return {
          id: row.id,
          takenAt: row.takenAt.toISOString(),
          label: row.label ?? null,
          notes: row.notes ?? null,
          overallScore: row.overallScore,
          deviationsCount: row.deviationsCount,
          frontThumbnailUrl,
        };
      }),
    );

    return { items, total, trend };
  }

  async function getForUser(userId: string, id: string): Promise<AssessmentDetail | null> {
    const [assessmentRow] = await db
      .select()
      .from(assessments)
      .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
      .limit(1);

    if (!assessmentRow) {
      return null;
    }

    const [viewRows, deviationRows] = await Promise.all([
      db.select().from(assessmentViews).where(eq(assessmentViews.assessmentId, id)),
      db
        .select()
        .from(assessmentDeviations)
        .where(eq(assessmentDeviations.assessmentId, id))
        .orderBy(asc(assessmentDeviations.orderIndex)),
    ]);

    if (viewRows.length < VIEW_TYPES.length) {
      return null;
    }

    return assembleAssessmentDetail(assessmentRow, viewRows, deviationRows);
  }

  async function updateForUser(
    userId: string,
    id: string,
    rawInput: PatchAssessmentInput,
  ): Promise<AssessmentDetail | null> {
    const parsed = patchAssessmentSchema.parse(rawInput);

    const txResult = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assessments)
        .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      const existingViews = await tx
        .select()
        .from(assessmentViews)
        .where(eq(assessmentViews.assessmentId, id));

      if (existingViews.length < VIEW_TYPES.length) {
        return null;
      }

      const now = new Date();
      const overridesByView = parsed.manualOverridesByView;
      const modifiedViews: ViewType[] = [];

      if (overridesByView) {
        for (const viewType of VIEW_TYPES) {
          if (
            Object.prototype.hasOwnProperty.call(overridesByView, viewType) &&
            overridesByView[viewType] !== undefined
          ) {
            modifiedViews.push(viewType);
          }
        }
      }

      const assessmentUpdates: Partial<typeof assessments.$inferInsert> = {
        updatedAt: now,
      };
      if (parsed.label !== undefined) {
        assessmentUpdates.label = parsed.label;
      }
      if (parsed.notes !== undefined) {
        assessmentUpdates.notes = parsed.notes;
      }
      if (parsed.takenAt !== undefined) {
        assessmentUpdates.takenAt = new Date(parsed.takenAt);
      }

      let updatedViews = existingViews;
      let updatedDeviations: AssessmentDeviationRow[];

      if (modifiedViews.length > 0 && overridesByView) {
        // Wholesale per-view replace for every present key; omitted views stay untouched
        const viewByType = new Map<ViewType, AssessmentViewRow>(
          existingViews.map((row) => [row.view, row]),
        );

        for (const viewType of modifiedViews) {
          const row = viewByType.get(viewType);
          if (!row) continue;
          const nextOverrides = normalizeManualOverridesRecord(overridesByView[viewType]);
          const [savedView] = await tx
            .update(assessmentViews)
            .set({
              manualOverrides: nextOverrides,
              updatedAt: now,
            })
            .where(eq(assessmentViews.id, row.id))
            .returning();
          viewByType.set(viewType, savedView);
        }

        updatedViews = VIEW_TYPES.map((vt) => viewByType.get(vt)!);

        const poseViews = {} as Record<ViewType, ViewPoseRecord>;
        for (const row of updatedViews) {
          poseViews[row.view] = viewRowToPoseRecord(row);
        }

        const analysis = analyzePosture(poseViews);
        assessmentUpdates.overallScore = analysis.score;
        assessmentUpdates.deviationsCount = analysis.deviationsCount;
        assessmentUpdates.estimatedCameraRollDeg = analysis.estimatedCameraRollDeg;
        assessmentUpdates.globalWarnings = analysis.globalWarnings;
        assessmentUpdates.analysisVersion = analysis.analysisVersion;

        await tx
          .delete(assessmentDeviations)
          .where(eq(assessmentDeviations.assessmentId, id));

        const deviationValues = analysis.deviations.map((d) => ({
          assessmentId: id,
          deviationId: d.id,
          orderIndex: d.orderIndex,
          title: d.title,
          severity: d.severity,
          detected: d.detected,
          direction: d.direction,
          metricDeg: d.metricDeg,
          absMetricDeg: d.absMetricDeg,
          secondaryMetrics: d.secondaryMetrics,
          deduction: d.deduction,
          findingText: d.findingText,
          primaryView: d.primaryView,
          overlays: d.overlays,
          warnings: d.warnings,
          usedManualOverrides: d.usedManualOverrides,
        }));

        updatedDeviations = await tx
          .insert(assessmentDeviations)
          .values(deviationValues)
          .returning();
      } else {
        updatedDeviations = await tx
          .select()
          .from(assessmentDeviations)
          .where(eq(assessmentDeviations.assessmentId, id))
          .orderBy(asc(assessmentDeviations.orderIndex));
      }

      const [updatedAssessment] = await tx
        .update(assessments)
        .set(assessmentUpdates)
        .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
        .returning();

      return {
        assessmentRow: updatedAssessment,
        viewRows: updatedViews,
        deviationRows: updatedDeviations,
      };
    });

    if (!txResult) {
      return null;
    }

    return assembleAssessmentDetail(
      txResult.assessmentRow,
      txResult.viewRows,
      txResult.deviationRows,
    );
  }

  async function deleteForUser(userId: string, id: string): Promise<boolean> {
    const [existing] = await db
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
      .limit(1);

    if (!existing) {
      return false;
    }

    const views = await db
      .select({ blobPathname: assessmentViews.blobPathname })
      .from(assessmentViews)
      .where(eq(assessmentViews.assessmentId, id));

    const pathnames = views.map((v) => v.blobPathname);

    const deleted = await db
      .delete(assessments)
      .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
      .returning({ id: assessments.id });

    if (deleted.length === 0) {
      return false;
    }

    if (pathnames.length > 0) {
      await storage.deleteMany(pathnames);
    }

    return true;
  }

  async function streamPhotoForUser(
    userId: string,
    id: string,
    view: ViewType,
    ifNoneMatch?: string,
  ): Promise<BlobStreamResult | null> {
    const [assessmentRow] = await db
      .select({ id: assessments.id })
      .from(assessments)
      .where(and(eq(assessments.id, id), eq(assessments.userId, userId)))
      .limit(1);

    if (!assessmentRow) {
      return null;
    }

    const [viewRow] = await db
      .select({ blobPathname: assessmentViews.blobPathname })
      .from(assessmentViews)
      .where(and(eq(assessmentViews.assessmentId, id), eq(assessmentViews.view, view)))
      .limit(1);

    if (!viewRow) {
      return null;
    }

    if (!validateUserBlobPathname(userId, viewRow.blobPathname)) {
      throw new ForbiddenError('Invalid or forbidden blob pathname');
    }

    return storage.getStream(viewRow.blobPathname, ifNoneMatch);
  }

  async function compareForUser(
    userId: string,
    baselineId: string,
    followUpId: string,
  ): Promise<CompareAssessmentsResult | null> {
    const [baseline, followUp] = await Promise.all([
      getForUser(userId, baselineId),
      getForUser(userId, followUpId),
    ]);

    if (!baseline || !followUp) {
      return null;
    }

    const comparison = compareAssessments(baseline, followUp);
    return {
      baseline,
      followUp,
      comparison,
    };
  }

  return {
    listForUser,
    getForUser,
    createForUser,
    updateForUser,
    deleteForUser,
    compareForUser,
    streamPhotoForUser,
    // Plan-compatible aliases
    listAssessments: listForUser,
    getAssessmentById: getForUser,
    createAssessment: createForUser,
    patchAssessment: updateForUser,
    deleteAssessment: deleteForUser,
    compareUserAssessments: compareForUser,
    getPhotoStream: streamPhotoForUser,
  };
}

export type AssessmentsService = ReturnType<typeof createAssessmentsService>;
