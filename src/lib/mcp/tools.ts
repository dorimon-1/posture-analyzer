import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { MCP_SCOPE_PHOTOS } from '@/lib/auth';
import type {
  AssessmentDetail,
  AssessmentsService,
  AssessmentViewDto,
  TrendPoint,
} from '@/lib/api/assessments-service';
import {
  CANONICAL_DEVIATION_IDS,
  VIEW_TYPES,
  type DeviationId,
  type DeviationResult,
  type ViewType,
} from '@/lib/posture/types';

export const MCP_NON_DIAGNOSTIC_DISCLAIMER =
  'PostureCheck provides screening measurements from 2D standing landmarks — not a medical diagnosis. Recommend consulting a qualified clinician or physical therapist for pain, injury, or clinical concerns.';

export interface McpToolCallLogEntry {
  userId: string;
  tool: string;
  timestamp: string;
}

export interface McpToolContext {
  userId: string;
  grantedScopes: ReadonlySet<string>;
  service: AssessmentsService;
  logToolCall?: (entry: McpToolCallLogEntry) => void;
}

function defaultLogToolCall(entry: McpToolCallLogEntry): void {
  // Structured metadata-only log (no assessment payloads or personal health data)
  console.info(JSON.stringify({ event: 'mcp_tool_call', ...entry }));
}

function parseOptionalDateBound(
  raw: string | undefined,
  bound: 'from' | 'to',
): { ok: true; ms: number | null } | { ok: false; error: string } {
  if (!raw || !raw.trim()) {
    return { ok: true, ms: null };
  }
  const trimmed = raw.trim();
  // Support date-only YYYY-MM-DD cleanly (inclusive end-of-day for `to`)
  const dateOnlyMatch = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const normalized = dateOnlyMatch
    ? `${trimmed}${bound === 'from' ? 'T00:00:00.000Z' : 'T23:59:59.999Z'}`
    : trimmed;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) {
    return { ok: false, error: `Invalid '${bound}' date: expected ISO-8601 date or timestamp.` };
  }
  return { ok: true, ms };
}

function filterTrendByDateRange(
  trend: TrendPoint[],
  fromMs: number | null,
  toMs: number | null,
): TrendPoint[] {
  return trend.filter((point) => {
    const t = Date.parse(point.takenAt);
    if (Number.isNaN(t)) return false;
    if (fromMs !== null && t < fromMs) return false;
    if (toMs !== null && t > toMs) return false;
    return true;
  });
}

function sanitizeDeviation(deviation: DeviationResult, includePhotos: boolean) {
  const base = {
    id: deviation.id,
    orderIndex: deviation.orderIndex,
    title: deviation.title,
    severity: deviation.severity,
    detected: deviation.detected,
    direction: deviation.direction,
    metricDeg: deviation.metricDeg,
    absMetricDeg: deviation.absMetricDeg,
    secondaryMetrics: deviation.secondaryMetrics,
    weight: deviation.weight,
    deduction: deviation.deduction,
    findingText: deviation.findingText,
    primaryView: deviation.primaryView,
    warnings: deviation.warnings,
    usedManualOverrides: deviation.usedManualOverrides,
  };
  if (includePhotos) {
    return {
      ...base,
      overlays: deviation.overlays,
    };
  }
  return base;
}

function sanitizeView(view: AssessmentViewDto) {
  return {
    view: view.view,
    imageWidth: view.imageWidth,
    imageHeight: view.imageHeight,
    flippedHorizontal: view.flippedHorizontal,
    photoUrl: view.photoUrl,
    autoLandmarks: view.autoLandmarks,
    worldLandmarks: view.worldLandmarks,
    manualOverrides: view.manualOverrides,
    validationWarnings: view.validationWarnings,
  };
}

function sanitizeAssessmentDetail(detail: AssessmentDetail, includePhotos: boolean) {
  const base = {
    id: detail.id,
    takenAt: detail.takenAt,
    label: detail.label,
    notes: detail.notes,
    overallScore: detail.overallScore,
    deviationsCount: detail.deviationsCount,
    estimatedCameraRollDeg: detail.estimatedCameraRollDeg,
    globalWarnings: detail.globalWarnings,
    faceBlurApplied: detail.faceBlurApplied,
    deviations: detail.deviations.map((d) => sanitizeDeviation(d, includePhotos)),
  };

  if (!includePhotos) {
    return base;
  }

  const views = {} as Record<ViewType, ReturnType<typeof sanitizeView>>;
  for (const viewType of VIEW_TYPES) {
    views[viewType] = sanitizeView(detail.views[viewType]);
  }
  return {
    ...base,
    views,
  };
}

function jsonTextResponse(payload: unknown, isError = false) {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
  };
}

export function createPostureMcpServer(ctx: McpToolContext): McpServer {
  const { userId, grantedScopes, service } = ctx;
  const logToolCall = ctx.logToolCall ?? defaultLogToolCall;
  const includePhotos = grantedScopes.has(MCP_SCOPE_PHOTOS);

  const server = new McpServer({
    name: 'posture-analyzer',
    version: '1.0.0',
  });

  function recordCall(tool: string): void {
    logToolCall({
      userId,
      tool,
      timestamp: new Date().toISOString(),
    });
  }

  server.registerTool(
    'list_assessments',
    {
      description:
        'List the authenticated user’s standing posture assessments (newest first), returning id, takenAt, label, overallScore (0–100), and deviationsCount. Call this first to find assessment IDs before inspecting details with get_assessment or comparing progress with compare_assessments to design or update a personalized corrective exercise/mobility program. Data is a screening assessment, not a medical diagnosis.',
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Maximum number of assessments to return (default 20, max 100).'),
        from: z
          .string()
          .optional()
          .describe('Optional inclusive start date/timestamp in ISO-8601 format (e.g. 2026-01-01).'),
        to: z
          .string()
          .optional()
          .describe('Optional inclusive end date/timestamp in ISO-8601 format (e.g. 2026-12-31).'),
      }),
    },
    async ({ limit, from, to }) => {
      recordCall('list_assessments');

      const parsedFrom = parseOptionalDateBound(from, 'from');
      if (!parsedFrom.ok) {
        return jsonTextResponse({ error: parsedFrom.error }, true);
      }
      const parsedTo = parseOptionalDateBound(to, 'to');
      if (!parsedTo.ok) {
        return jsonTextResponse({ error: parsedTo.error }, true);
      }

      const { trend } = await service.listForUser(userId, { sort: 'date_desc', limit: 1 });
      const filtered = filterTrendByDateRange(trend, parsedFrom.ms, parsedTo.ms);
      const newestFirst = [...filtered].reverse();
      const maxItems = limit ?? 20;
      const assessments = newestFirst.slice(0, maxItems).map((item) => ({
        id: item.id,
        takenAt: item.takenAt,
        label: item.label,
        overallScore: item.overallScore,
        deviationsCount: item.deviationsCount,
      }));

      return jsonTextResponse({
        assessments,
        total: filtered.length,
        disclaimer: MCP_NON_DIAGNOSTIC_DISCLAIMER,
      });
    },
  );

  server.registerTool(
    'get_assessment',
    {
      description:
        'Retrieve a single posture assessment by UUID, including the overall 0–100 posture score, global advisories, and all 10 biomechanical deviations (severity, direction, metricDeg, findingText, warnings). Use this to inspect the user’s specific postural findings when building a tailored corrective exercise and mobility program. Photo URLs and landmarks are omitted unless the user explicitly granted posture:photos. Data is a screening assessment, not a medical diagnosis.',
      inputSchema: z.object({
        id: z.string().uuid().describe('UUID of the assessment to inspect.'),
      }),
    },
    async ({ id }) => {
      recordCall('get_assessment');

      const detail = await service.getForUser(userId, id);
      if (!detail) {
        return jsonTextResponse({ error: 'Assessment not found' }, true);
      }

      return jsonTextResponse({
        ...sanitizeAssessmentDetail(detail, includePhotos),
        disclaimer: MCP_NON_DIAGNOSTIC_DISCLAIMER,
      });
    },
  );

  server.registerTool(
    'compare_assessments',
    {
      description:
        'Compare a baseline assessment (a) and a follow-up assessment (b) side by side, returning overall score delta, deviations count delta, and per-deviation degree changes (improved, worsened, or unchanged). Use this to measure how a user responded to their corrective posture routine and decide what to adjust next. Photo URLs and landmarks are omitted unless posture:photos was granted. Data is a screening assessment, not a medical diagnosis.',
      inputSchema: z.object({
        a: z.string().uuid().describe('Baseline assessment UUID.'),
        b: z.string().uuid().describe('Follow-up assessment UUID.'),
      }),
    },
    async ({ a, b }) => {
      recordCall('compare_assessments');

      const result = await service.compareForUser(userId, a, b);
      if (!result) {
        return jsonTextResponse({ error: 'One or both assessments were not found' }, true);
      }

      return jsonTextResponse({
        baseline: sanitizeAssessmentDetail(result.baseline, includePhotos),
        followUp: sanitizeAssessmentDetail(result.followUp, includePhotos),
        comparison: result.comparison,
        disclaimer: MCP_NON_DIAGNOSTIC_DISCLAIMER,
      });
    },
  );

  server.registerTool(
    'get_score_trend',
    {
      description:
        'Retrieve the authenticated user’s posture score trend and per-deviation severity & angle history ordered oldest-first across an optional date range. Use this to identify persistent vs. improving deviations over time when designing or refining a multi-week corrective posture program. Never includes photo URLs or landmarks. Data is a screening assessment, not a medical diagnosis.',
      inputSchema: z.object({
        from: z
          .string()
          .optional()
          .describe('Optional inclusive start date/timestamp in ISO-8601 format.'),
        to: z
          .string()
          .optional()
          .describe('Optional inclusive end date/timestamp in ISO-8601 format.'),
      }),
    },
    async ({ from, to }) => {
      recordCall('get_score_trend');

      const parsedFrom = parseOptionalDateBound(from, 'from');
      if (!parsedFrom.ok) {
        return jsonTextResponse({ error: parsedFrom.error }, true);
      }
      const parsedTo = parseOptionalDateBound(to, 'to');
      if (!parsedTo.ok) {
        return jsonTextResponse({ error: parsedTo.error }, true);
      }

      const { trend } = await service.listForUser(userId, { sort: 'date_asc', limit: 1 });
      const filtered = filterTrendByDateRange(trend, parsedFrom.ms, parsedTo.ms).slice(-100);

      const details = await Promise.all(
        filtered.map((point) => service.getForUser(userId, point.id)),
      );

      const perDeviationSeries = {} as Record<
        DeviationId,
        Array<{
          assessmentId: string;
          takenAt: string;
          severity: DeviationResult['severity'];
          direction: string;
          metricDeg: number;
          detected: boolean;
        }>
      >;
      for (const devId of CANONICAL_DEVIATION_IDS) {
        perDeviationSeries[devId] = [];
      }

      const points: Array<{
        id: string;
        takenAt: string;
        label: string | null;
        overallScore: number;
        deviationsCount: number;
      }> = [];

      for (let i = 0; i < filtered.length; i++) {
        const point = filtered[i];
        const detail = details[i];
        if (!detail) continue;

        points.push({
          id: point.id,
          takenAt: point.takenAt,
          label: point.label,
          overallScore: point.overallScore,
          deviationsCount: point.deviationsCount,
        });

        for (const dev of detail.deviations) {
          if (perDeviationSeries[dev.id]) {
            perDeviationSeries[dev.id].push({
              assessmentId: detail.id,
              takenAt: detail.takenAt,
              severity: dev.severity,
              direction: dev.direction,
              metricDeg: dev.metricDeg,
              detected: dev.detected,
            });
          }
        }
      }

      return jsonTextResponse({
        points,
        perDeviationSeries,
        disclaimer: MCP_NON_DIAGNOSTIC_DISCLAIMER,
      });
    },
  );

  return server;
}
