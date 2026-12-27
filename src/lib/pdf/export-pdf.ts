'use client';

import React from 'react';
import type { AssessmentDetail } from '@/lib/api/assessment-schemas';
import { bakeAssessmentPdfImages } from './bake-overlays';

function formatFilenameDate(takenAt: string): string {
  const parsed = new Date(takenAt);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

/**
 * Generate and download a client-side PDF posture report.
 * - Fetches all 4 photos strictly via same-origin `/api/assessments/[id]/photos/[view]`.
 * - Bakes cover JPEGs and per-deviation annotated JPEGs on offscreen `<canvas>`.
 * - Lazily imports `@react-pdf/renderer` + `PostureReportDocument` to keep initial JS bundles lean.
 * - Triggers browser download (`posture-report-YYYY-MM-DD.pdf`) and always revokes the object URL in `finally`.
 */
export async function exportAssessmentPdf(
  assessment: AssessmentDetail,
  opts?: { showEducationalCopy?: boolean },
): Promise<void> {
  const baked = await bakeAssessmentPdfImages(assessment);

  const [{ pdf }, { PostureReportDocument }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./PostureReportDocument'),
  ]);

  const docElement = React.createElement(PostureReportDocument, {
    assessment,
    coverPhotos: baked.coverByView,
    deviationPhotos: baked.deviationById,
    showEducationalCopy: opts?.showEducationalCopy ?? true,
  });

  const blob = await pdf(
    docElement as unknown as React.ReactElement<Record<string, unknown>>,
  ).toBlob();

  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `posture-report-${formatFilenameDate(assessment.takenAt)}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
