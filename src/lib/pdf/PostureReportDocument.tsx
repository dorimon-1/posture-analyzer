'use client';

import React from 'react';
import {
  Circle,
  Document,
  Image,
  Line,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
} from '@react-pdf/renderer';
import type { AssessmentDetail } from '@/lib/api/assessment-schemas';
import {
  getEducationalCopy,
  NON_DIAGNOSTIC_DISCLAIMER,
} from '@/lib/posture/educational-copy';
import { getScoreBand } from '@/lib/posture/thresholds';
import type {
  DeviationId,
  DeviationResult,
  Severity,
  ViewType,
} from '@/lib/posture/types';
import {
  getIdealDiagramSpec,
  IDEAL_PALETTE,
  type SvgPrimitive,
} from '@/lib/visuals/ideal-silhouettes';

export interface TocEntry {
  number: number;
  index: number;
  id: DeviationId;
  title: string;
  label: string;
  severity: Severity;
  metricDeg: number;
}

export interface PostureReportDocumentProps {
  assessment: AssessmentDetail;
  coverPhotos: Record<ViewType, string>;
  deviationPhotos: Record<string, string>;
  showEducationalCopy?: boolean;
}

const VIEW_LABELS: Record<ViewType, string> = {
  front: 'Front View',
  left_side: 'Left Side View',
  right_side: 'Right Side View',
  back: 'Back View',
};

const SCORE_COLORS: Record<'green' | 'amber' | 'red', { text: string; bg: string; border: string }> = {
  green: { text: '#16A34A', bg: '#F0FDF4', border: '#BBF7D0' },
  amber: { text: '#D98A16', bg: '#FFFBEB', border: '#FDE68A' },
  red: { text: '#DC2626', bg: '#FEF2F2', border: '#FECACA' },
};

const SEVERITY_STYLE: Record<
  Severity,
  { label: string; text: string; bg: string; border: string }
> = {
  normal: { label: 'Normal', text: '#15803D', bg: '#ECFDF5', border: '#A7F3D0' },
  mild: { label: 'Mild', text: '#B45309', bg: '#FFFBEB', border: '#FDE68A' },
  moderate: { label: 'Moderate', text: '#C2410C', bg: '#FFF7ED', border: '#FDBA74' },
  severe: { label: 'Severe', text: '#DC2626', bg: '#FEF2F2', border: '#FCA5A5' },
};

const styles = StyleSheet.create({
  page: {
    fontFamily: 'Helvetica',
    fontSize: 9.5,
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
    paddingTop: 50,
    paddingBottom: 46,
    paddingHorizontal: 36,
  },
  fixedHeader: {
    position: 'absolute',
    top: 16,
    left: 36,
    right: 36,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 6,
    borderBottomWidth: 0.75,
    borderBottomColor: '#E2E8F0',
  },
  headerBrand: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 8.5,
    color: '#334155',
    letterSpacing: 0.4,
  },
  headerMeta: {
    fontSize: 8,
    color: '#64748B',
  },
  fixedFooter: {
    position: 'absolute',
    bottom: 16,
    left: 36,
    right: 36,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: 0.75,
    borderTopColor: '#E2E8F0',
  },
  footerText: {
    fontSize: 8,
    color: '#64748B',
  },

  // Page 1: Cover
  coverHero: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 18,
    marginBottom: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  coverHeroLeft: {
    flexDirection: 'column',
    flexGrow: 1,
  },
  coverEyebrow: {
    fontSize: 9.5,
    color: '#475569',
    marginBottom: 2,
  },
  coverScoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  coverScoreValue: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 34,
    lineHeight: 1.05,
  },
  coverDeviationPill: {
    marginLeft: 12,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  coverDeviationPillText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9.5,
    color: '#1E293B',
  },
  coverMetaRight: {
    alignItems: 'flex-end',
    maxWidth: 190,
  },
  coverLabelText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    color: '#0F172A',
    marginBottom: 2,
  },
  coverDateText: {
    fontSize: 8.5,
    color: '#64748B',
  },
  coverNotesText: {
    fontSize: 8,
    color: '#475569',
    marginTop: 4,
    textAlign: 'right',
  },
  advisoryBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  advisoryText: {
    fontSize: 8,
    color: '#92400E',
    lineHeight: 1.35,
  },
  sectionHeading: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 11,
    color: '#0F172A',
    marginBottom: 8,
  },
  photoGridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  photoCard: {
    width: '48.8%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 6,
    alignItems: 'center',
  },
  coverPhotoImage: {
    width: '100%',
    height: 222,
    objectFit: 'contain',
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
  },
  photoCaption: {
    marginTop: 5,
    fontFamily: 'Helvetica-Bold',
    fontSize: 8.5,
    color: '#334155',
  },

  // Page 2: Contents & Summary
  pageTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 17,
    color: '#0F172A',
    marginBottom: 4,
  },
  pageSubtitle: {
    fontSize: 9.5,
    color: '#475569',
    marginBottom: 14,
  },
  tocTable: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 16,
  },
  tocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderBottomWidth: 0.75,
    borderBottomColor: '#E2E8F0',
  },
  tocRowLast: {
    borderBottomWidth: 0,
  },
  tocLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 1,
  },
  tocNumBox: {
    width: 26,
  },
  tocNumText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: '#475569',
  },
  tocTitleText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: '#0F172A',
  },
  tocRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metricText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9.5,
    color: '#334155',
    width: 48,
    textAlign: 'right',
    marginRight: 8,
  },
  severityBadge: {
    paddingVertical: 2.5,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 0.75,
    minWidth: 58,
    alignItems: 'center',
  },
  severityBadgeText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 8,
  },
  allNormalCard: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    padding: 14,
    marginBottom: 14,
  },
  allNormalTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 12,
    color: '#065F46',
    marginBottom: 4,
  },
  allNormalBody: {
    fontSize: 9.5,
    color: '#047857',
    lineHeight: 1.4,
  },
  normalSectionTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10.5,
    color: '#334155',
    marginBottom: 6,
  },
  normalTable: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    overflow: 'hidden',
  },
  normalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderBottomWidth: 0.75,
    borderBottomColor: '#F1F5F9',
  },
  normalTitle: {
    fontSize: 9,
    color: '#334155',
    flexGrow: 1,
  },
  normalMetric: {
    fontSize: 8.5,
    color: '#64748B',
    width: 48,
    textAlign: 'right',
    marginRight: 8,
  },

  // Pages 3..(2+N): Individual Deviation Page
  deviationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  deviationTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: 340,
  },
  deviationNumberBadge: {
    backgroundColor: '#0F172A',
    borderRadius: 5,
    paddingVertical: 3,
    paddingHorizontal: 7,
    marginRight: 8,
  },
  deviationNumberText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: '#FFFFFF',
  },
  deviationTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 14,
    color: '#0F172A',
  },
  deviationBadges: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  degreePill: {
    backgroundColor: '#F1F5F9',
    borderWidth: 0.75,
    borderColor: '#CBD5E1',
    borderRadius: 999,
    paddingVertical: 3,
    paddingHorizontal: 9,
    marginRight: 6,
  },
  degreePillText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9,
    color: '#0F172A',
  },
  findingBox: {
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 3,
    borderLeftColor: '#0F172A',
    borderRadius: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  findingText: {
    fontSize: 10,
    color: '#1E293B',
    lineHeight: 1.4,
  },
  deviationWarningBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 0.75,
    borderColor: '#FDE68A',
    borderRadius: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  deviationWarningText: {
    fontSize: 8,
    color: '#92400E',
  },
  visualComparisonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  idealCard: {
    width: '44%',
    backgroundColor: IDEAL_PALETTE.cardBg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  photoCompareCard: {
    width: '53.5%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  visualCardLabel: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9,
    color: '#334155',
    marginBottom: 6,
  },
  visualCardSubLabel: {
    fontSize: 7.5,
    color: '#64748B',
    marginTop: 5,
  },
  deviationPhotoImage: {
    width: 220,
    height: 280,
    objectFit: 'contain',
    backgroundColor: '#F1F5F9',
    borderRadius: 4,
  },
  eduRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  eduCard: {
    width: '48.8%',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 10,
  },
  eduHeading: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9.5,
    color: '#0F172A',
    marginBottom: 6,
  },
  bulletRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  bulletDot: {
    width: 10,
    fontSize: 8.5,
    color: '#10B981',
    fontFamily: 'Helvetica-Bold',
  },
  bulletText: {
    flex: 1,
    fontSize: 8.3,
    color: '#334155',
    lineHeight: 1.38,
  },
  measurementOnlyNote: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  measurementOnlyText: {
    fontSize: 8.5,
    color: '#64748B',
  },

  // Final Page: Next Steps & Disclaimer
  nextCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
  },
  nextCardTitle: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10.5,
    color: '#0F172A',
    marginBottom: 4,
  },
  nextCardBody: {
    fontSize: 9,
    color: '#334155',
    lineHeight: 1.45,
  },
  metaSummaryBox: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    padding: 12,
    marginTop: 6,
    marginBottom: 14,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  metaKey: {
    fontSize: 8.5,
    color: '#64748B',
  },
  metaVal: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 8.5,
    color: '#0F172A',
  },
  disclaimerBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 8,
    padding: 14,
    marginTop: 8,
  },
  disclaimerHeading: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 9.5,
    color: '#991B1B',
    marginBottom: 4,
  },
  disclaimerText: {
    fontFamily: 'Helvetica-Bold',
    fontSize: 10,
    color: '#7F1D1D',
    lineHeight: 1.45,
  },
});

function formatReportDate(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return parsed.toISOString().slice(0, 10);
}

function formatSignedDeg(deg: number): string {
  const safe = Number.isFinite(deg) ? deg : 0;
  const rounded = Math.round(safe * 10) / 10;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const sign = normalized > 0 ? '+' : '';
  return `${sign}${normalized.toFixed(1)}°`;
}

function renderPdfSvgPrimitive(prim: SvgPrimitive, key: string): React.ReactElement {
  switch (prim.kind) {
    case 'path':
      return (
        <Path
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
        <Line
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
        <Circle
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

/**
 * Build strictly 1-based Table of Contents entries (`1.`..`10.`, never `0.`)
 * over detected deviations ordered by canonical `orderIndex`.
 */
export function buildTocEntries(deviations: DeviationResult[]): TocEntry[] {
  const detected = [...deviations]
    .filter((d) => d.detected)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  return detected.map((d, idx) => {
    const number = idx + 1;
    return {
      number,
      index: number,
      id: d.id,
      title: d.title,
      label: `${number}. ${d.title}`,
      severity: d.severity,
      metricDeg: d.metricDeg,
    };
  });
}

export function PostureReportDocument({
  assessment,
  coverPhotos,
  deviationPhotos,
  showEducationalCopy = true,
}: PostureReportDocumentProps) {
  'use no memo';

  const includeCopy = showEducationalCopy !== false;
  const scoreBand = getScoreBand(assessment.overallScore);
  const scoreTheme = SCORE_COLORS[scoreBand];
  const dateLabel = formatReportDate(assessment.takenAt);
  const reportTitle = assessment.label?.trim() || 'Standing Posture Assessment';
  const footerLeft = `${reportTitle} | ${dateLabel}`;

  const sortedDeviations = [...assessment.deviations].sort(
    (a, b) => a.orderIndex - b.orderIndex,
  );
  const detectedDeviations = sortedDeviations.filter((d) => d.detected);
  const normalDeviations = sortedDeviations.filter((d) => !d.detected);
  const tocEntries = buildTocEntries(assessment.deviations);
  const deviationCount = detectedDeviations.length;
  const deviationCountLabel = `${deviationCount} ${deviationCount === 1 ? 'deviation' : 'deviations'} found`;

  const renderChrome = () => (
    <>
      <View style={styles.fixedHeader} fixed>
        <Text style={styles.headerBrand}>POSTURE ASSESSMENT REPORT</Text>
        <Text style={styles.headerMeta}>{`${reportTitle} | ${dateLabel}`}</Text>
      </View>
      <View style={styles.fixedFooter} fixed>
        <Text style={styles.footerText}>{footerLeft}</Text>
        <Text
          style={styles.footerText}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </View>
    </>
  );

  return (
    <Document
      title={`Posture Assessment Report - ${reportTitle} (${dateLabel})`}
      author="Posture Analyzer"
      subject="4-View Standing Posture Assessment"
    >
      {/* Page 1: Cover Summary & 2x2 Photo Grid */}
      <Page size="A4" style={styles.page}>
        {renderChrome()}

        <View
          style={[
            styles.coverHero,
            {
              backgroundColor: scoreTheme.bg,
              borderColor: scoreTheme.border,
            },
          ]}
          wrap={false}
        >
          <View style={styles.coverHeroLeft}>
            <Text style={styles.coverEyebrow}>Your posture score is</Text>
            <View style={styles.coverScoreRow}>
              <Text style={[styles.coverScoreValue, { color: scoreTheme.text }]}>
                {`${assessment.overallScore.toFixed(1)}%`}
              </Text>
              <View style={styles.coverDeviationPill}>
                <Text style={styles.coverDeviationPillText}>{deviationCountLabel}</Text>
              </View>
            </View>
          </View>
          <View style={styles.coverMetaRight}>
            <Text style={styles.coverLabelText}>{reportTitle}</Text>
            <Text style={styles.coverDateText}>{`Recorded ${dateLabel}`}</Text>
            {assessment.notes ? (
              <Text style={styles.coverNotesText}>
                {assessment.notes.length > 90
                  ? `${assessment.notes.slice(0, 87)}...`
                  : assessment.notes}
              </Text>
            ) : null}
          </View>
        </View>

        {assessment.globalWarnings.length > 0 ? (
          <View style={styles.advisoryBox} wrap={false}>
            {assessment.globalWarnings.slice(0, 2).map((warning, idx) => (
              <Text key={`adv-${idx}`} style={styles.advisoryText}>
                {`Advisory: ${warning}`}
              </Text>
            ))}
          </View>
        ) : null}

        <Text style={styles.sectionHeading}>4-View Posture Capture</Text>

        <View style={styles.photoGridRow} wrap={false}>
          <View style={styles.photoCard}>
            <Image src={coverPhotos.front} style={styles.coverPhotoImage} />
            <Text style={styles.photoCaption}>{VIEW_LABELS.front}</Text>
          </View>
          <View style={styles.photoCard}>
            <Image src={coverPhotos.left_side} style={styles.coverPhotoImage} />
            <Text style={styles.photoCaption}>{VIEW_LABELS.left_side}</Text>
          </View>
        </View>

        <View style={styles.photoGridRow} wrap={false}>
          <View style={styles.photoCard}>
            <Image src={coverPhotos.right_side} style={styles.coverPhotoImage} />
            <Text style={styles.photoCaption}>{VIEW_LABELS.right_side}</Text>
          </View>
          <View style={styles.photoCard}>
            <Image src={coverPhotos.back} style={styles.coverPhotoImage} />
            <Text style={styles.photoCaption}>{VIEW_LABELS.back}</Text>
          </View>
        </View>
      </Page>

      {/* Page 2: Contents & Normal Range Summary */}
      <Page size="A4" style={styles.page}>
        {renderChrome()}

        <Text style={styles.pageTitle}>Contents</Text>
        <Text style={styles.pageSubtitle}>
          {deviationCount > 0
            ? `${deviationCountLabel} across 10 standardized standing posture checks.`
            : 'Summary of all 10 standardized standing posture checks.'}
        </Text>

        {tocEntries.length > 0 ? (
          <View style={styles.tocTable} wrap={false}>
            {tocEntries.map((entry, idx) => {
              const sev = SEVERITY_STYLE[entry.severity];
              const isLast = idx === tocEntries.length - 1;
              return (
                <View
                  key={entry.id}
                  style={isLast ? [styles.tocRow, styles.tocRowLast] : styles.tocRow}
                >
                  <View style={styles.tocLeft}>
                    <View style={styles.tocNumBox}>
                      <Text style={styles.tocNumText}>{`${entry.number}.`}</Text>
                    </View>
                    <Text style={styles.tocTitleText}>{entry.title}</Text>
                  </View>
                  <View style={styles.tocRight}>
                    <Text style={styles.metricText}>{formatSignedDeg(entry.metricDeg)}</Text>
                    <View
                      style={[
                        styles.severityBadge,
                        { backgroundColor: sev.bg, borderColor: sev.border },
                      ]}
                    >
                      <Text style={[styles.severityBadgeText, { color: sev.text }]}>
                        {sev.label}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.allNormalCard} wrap={false}>
            <Text style={styles.allNormalTitle}>
              All measured posture indicators are within normal range
            </Text>
            <Text style={styles.allNormalBody}>
              No significant postural deviations were detected across the 4-view standing assessment.
              All 10 individual measurements are listed below for your longitudinal baseline record.
            </Text>
          </View>
        )}

        {normalDeviations.length > 0 ? (
          <View wrap={false}>
            <Text style={styles.normalSectionTitle}>
              {`Within normal range (${normalDeviations.length})`}
            </Text>
            <View style={styles.normalTable}>
              {normalDeviations.map((item, idx) => {
                const isLast = idx === normalDeviations.length - 1;
                const normalSev = SEVERITY_STYLE.normal;
                return (
                  <View
                    key={item.id}
                    style={isLast ? [styles.normalRow, styles.tocRowLast] : styles.normalRow}
                  >
                    <Text style={styles.normalTitle}>{item.title}</Text>
                    <Text style={styles.normalMetric}>{formatSignedDeg(item.metricDeg)}</Text>
                    <View
                      style={[
                        styles.severityBadge,
                        { backgroundColor: normalSev.bg, borderColor: normalSev.border },
                      ]}
                    >
                      <Text style={[styles.severityBadgeText, { color: normalSev.text }]}>
                        {normalSev.label}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </Page>

      {/* Pages 3..(2+N): Strictly 1 detected deviation per page */}
      {detectedDeviations.map((deviation, idx) => {
        const number = idx + 1;
        const sev = SEVERITY_STYLE[deviation.severity];
        const idealSpec = getIdealDiagramSpec(deviation.id, deviation.primaryView);
        const annotatedSrc =
          deviationPhotos[deviation.id] ?? coverPhotos[deviation.primaryView];
        const eduCopy = getEducationalCopy(deviation.id, deviation.direction);

        return (
          <Page key={deviation.id} size="A4" style={styles.page}>
            {renderChrome()}

            <View style={styles.deviationHeader} wrap={false}>
              <View style={styles.deviationTitleGroup}>
                <View style={styles.deviationNumberBadge}>
                  <Text style={styles.deviationNumberText}>{`${number}.`}</Text>
                </View>
                <Text style={styles.deviationTitle}>{deviation.title}</Text>
              </View>
              <View style={styles.deviationBadges}>
                <View style={styles.degreePill}>
                  <Text style={styles.degreePillText}>
                    {formatSignedDeg(deviation.metricDeg)}
                  </Text>
                </View>
                <View
                  style={[
                    styles.severityBadge,
                    { backgroundColor: sev.bg, borderColor: sev.border },
                  ]}
                >
                  <Text style={[styles.severityBadgeText, { color: sev.text }]}>
                    {sev.label}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.findingBox} wrap={false}>
              <Text style={styles.findingText}>{deviation.findingText}</Text>
            </View>

            {deviation.warnings.length > 0 ? (
              <View style={styles.deviationWarningBox} wrap={false}>
                <Text style={styles.deviationWarningText}>
                  {`Note: ${deviation.warnings[0]}`}
                </Text>
              </View>
            ) : null}

            <View style={styles.visualComparisonRow} wrap={false}>
              <View style={styles.idealCard}>
                <Text style={styles.visualCardLabel}>Ideal Posture</Text>
                <Svg viewBox={idealSpec.viewBox} width={140} height={280}>
                  {idealSpec.body.map((prim, pIdx) =>
                    renderPdfSvgPrimitive(prim, `body-${pIdx}`),
                  )}
                  {idealSpec.guides.map((prim, gIdx) =>
                    renderPdfSvgPrimitive(prim, `guide-${gIdx}`),
                  )}
                </Svg>
                <Text style={styles.visualCardSubLabel}>
                  {`Reference (${VIEW_LABELS[deviation.primaryView]})`}
                </Text>
              </View>

              <View style={styles.photoCompareCard}>
                <Text style={styles.visualCardLabel}>Your Measurement</Text>
                <Image src={annotatedSrc} style={styles.deviationPhotoImage} />
                <Text style={styles.visualCardSubLabel}>
                  {`${VIEW_LABELS[deviation.primaryView]} | Measured ${formatSignedDeg(deviation.metricDeg)}`}
                </Text>
              </View>
            </View>

            {includeCopy ? (
              <View style={styles.eduRow} wrap={false}>
                <View style={styles.eduCard} wrap={false}>
                  <Text style={styles.eduHeading}>How does it affect you?</Text>
                  {eduCopy.effects.map((bullet, bIdx) => (
                    <View key={`eff-${bIdx}`} style={styles.bulletRow}>
                      <Text style={styles.bulletDot}>-</Text>
                      <Text style={styles.bulletText}>{bullet}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.eduCard} wrap={false}>
                  <Text style={styles.eduHeading}>Why did it happen?</Text>
                  {eduCopy.causes.map((bullet, bIdx) => (
                    <View key={`cause-${bIdx}`} style={styles.bulletRow}>
                      <Text style={styles.bulletDot}>-</Text>
                      <Text style={styles.bulletText}>{bullet}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.measurementOnlyNote} wrap={false}>
                <Text style={styles.measurementOnlyText}>
                  Educational guidance hidden (measurement-only report mode).
                </Text>
              </View>
            )}
          </Page>
        );
      })}

      {/* Final Page: What happens next & Non-Diagnostic Disclaimer */}
      <Page size="A4" style={styles.page}>
        {renderChrome()}

        <Text style={styles.pageTitle}>What happens next</Text>
        <Text style={styles.pageSubtitle}>
          Using your standing posture measurements consistently over time.
        </Text>

        <View style={styles.nextCard} wrap={false}>
          <Text style={styles.nextCardTitle}>1. Re-assess under consistent setup</Text>
          <Text style={styles.nextCardBody}>
            For accurate longitudinal comparisons, capture future 4-view assessments at the same
            camera height, level tripod angle, lighting, and relaxed barefoot stance every 2 to 4
            weeks.
          </Text>
        </View>

        <View style={styles.nextCard} wrap={false}>
          <Text style={styles.nextCardTitle}>2. Track degree trends, not single snapshots</Text>
          <Text style={styles.nextCardBody}>
            Small day-to-day stance variations of 1-2 degrees are expected. Use the Compare view in
            your dashboard to observe directional trends across multiple assessments.
          </Text>
        </View>

        <View style={styles.nextCard} wrap={false}>
          <Text style={styles.nextCardTitle}>3. Consult a qualified professional for care</Text>
          <Text style={styles.nextCardBody}>
            If you experience pain, discomfort, numbness, or wish to create a personalized mobility
            or rehabilitation program, share these measurements with a licensed physical therapist
            or clinician.
          </Text>
        </View>

        <View style={styles.metaSummaryBox} wrap={false}>
          <View style={styles.metaRow}>
            <Text style={styles.metaKey}>Assessment Label</Text>
            <Text style={styles.metaVal}>{reportTitle}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaKey}>Date Recorded</Text>
            <Text style={styles.metaVal}>{dateLabel}</Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaKey}>Overall Posture Score</Text>
            <Text style={styles.metaVal}>
              {`${assessment.overallScore.toFixed(1)}% (${deviationCountLabel})`}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Text style={styles.metaKey}>Face Privacy Blur</Text>
            <Text style={styles.metaVal}>
              {assessment.faceBlurApplied ? 'Applied before upload' : 'Disabled'}
            </Text>
          </View>
          {assessment.estimatedCameraRollDeg !== null ? (
            <View style={styles.metaRow}>
              <Text style={styles.metaKey}>Camera Roll Compensation</Text>
              <Text style={styles.metaVal}>
                {formatSignedDeg(assessment.estimatedCameraRollDeg)}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.disclaimerBox} wrap={false}>
          <Text style={styles.disclaimerHeading}>Important Non-Diagnostic Notice</Text>
          <Text style={styles.disclaimerText}>{NON_DIAGNOSTIC_DISCLAIMER}</Text>
        </View>
      </Page>
    </Document>
  );
}
