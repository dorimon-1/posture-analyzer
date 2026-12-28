// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { DeviationCard } from '../DeviationCard';
import { AssessmentReportClient } from '../AssessmentReportClient';
import { CompareClient } from '../../compare/CompareClient';
import { analyzePosture } from '../../../lib/posture/analyze';
import { compareAssessments } from '../../../lib/posture/compare';
import { NON_DIAGNOSTIC_DISCLAIMER } from '../../../lib/posture/educational-copy';
import { makeSyntheticQuad } from '../../../lib/posture/__tests__/fixtures';
import type {
  AssessmentDetail,
  AssessmentSummary,
  AssessmentViewDto,
} from '../../../lib/api/assessment-schemas';
import type { ViewType } from '../../../lib/posture/types';

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockExportAssessmentPdf = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
    replace: vi.fn(),
  }),
  usePathname: () => '/assessments/a1',
}));

vi.mock('@/lib/pdf/export-pdf', () => ({
  exportAssessmentPdf: (...args: unknown[]) => mockExportAssessmentPdf(...args),
}));

function makeDetail(
  id: string,
  opts: {
    mode?: 'all10' | 'partial' | 'none';
    forwardHeadDeg?: number;
    label?: string;
    notes?: string;
    takenAt?: string;
    estimatedCameraRollDeg?: number | null;
    globalWarnings?: string[];
  } = {},
): AssessmentDetail {
  const mode = opts.mode ?? 'all10';
  const quad =
    mode === 'none'
      ? makeSyntheticQuad()
      : mode === 'partial'
        ? makeSyntheticQuad({
            forwardHeadDeg: opts.forwardHeadDeg ?? 16,
            headTiltDeg: 4.0,
          })
        : makeSyntheticQuad({
            upperRotDeg: 9,
            lowerRotDeg: 11,
            thoracicLeanDeg: 2.5,
            headTiltDeg: 3.5,
            roundedShDeg: 7.5,
            forwardHeadDeg: opts.forwardHeadDeg ?? 15,
            shoulderImbDeg: 2.5,
            hipImbDeg: 2.5,
            kneeVarusDeg: 5.5,
            swaybackDeg: 7.5,
          });

  const res = analyzePosture(quad);
  const views = Object.fromEntries(
    Object.entries(quad).map(([k, v]) => [
      k,
      {
        ...v,
        manualOverrides: v.manualOverrides ?? {},
        blobPathname: `users/u1/assessments/${id}/${k}.jpg`,
        blobByteSize: 180000,
        photoUrl: `/img/${id}/${k}.jpg`,
        photoProxyUrl: `/api/assessments/${id}/photos/${k}`,
        validationWarnings: [],
      } satisfies AssessmentViewDto,
    ]),
  ) as unknown as Record<ViewType, AssessmentViewDto>;

  return {
    id,
    label: opts.label ?? `Assessment ${id}`,
    notes: opts.notes ?? 'Morning check-in',
    takenAt: opts.takenAt ?? '2026-12-27T09:17:00.000Z',
    overallScore: res.score,
    deviationsCount: res.deviationsCount,
    estimatedCameraRollDeg:
      opts.estimatedCameraRollDeg !== undefined
        ? opts.estimatedCameraRollDeg
        : res.estimatedCameraRollDeg,
    globalWarnings: opts.globalWarnings ?? res.globalWarnings,
    faceBlurApplied: true,
    views,
    deviations: res.deviations,
  };
}

function makeSummary(detail: AssessmentDetail): AssessmentSummary {
  return {
    id: detail.id,
    takenAt: detail.takenAt,
    label: detail.label,
    notes: detail.notes,
    overallScore: detail.overallScore,
    deviationsCount: detail.deviationsCount,
    frontThumbnailUrl: detail.views.front.photoUrl,
  };
}

beforeEach(() => {
  mockPush.mockReset();
  mockRefresh.mockReset();
  mockExportAssessmentPdf.mockReset();
  mockExportAssessmentPdf.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DeviationCard', () => {
  it('renders 1-based heading, severity + signed degree badge, visual comparison, and toggleable educational copy', () => {
    const detail = makeDetail('d1', { mode: 'all10', forwardHeadDeg: 16 });
    const fhp = detail.deviations.find((d) => d.id === 'forward_head')!;

    const { getByText, queryByText, container, rerender } = render(
      <DeviationCard
        index={6}
        deviation={fhp}
        view={detail.views[fhp.primaryView]}
        showEducationalCopy={true}
      />,
    );

    expect(getByText(/6\.\s*Forward head position/i)).toBeTruthy();
    expect(getByText(fhp.findingText)).toBeTruthy();
    // Signed degree badge with severity
    expect(getByText(/moderate|severe|mild/i)).toBeTruthy();
    expect(getByText(/[+-]\d+\.\d°/)).toBeTruthy();
    // Plain <img> and Ideal SVG
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      detail.views[fhp.primaryView].photoUrl,
    );
    expect(container.querySelector('svg[role="img"]')).toBeTruthy();
    // Educational notes visible
    expect(getByText(/How does it affect you\?/i)).toBeTruthy();
    expect(getByText(/Why did it happen\?/i)).toBeTruthy();

    // Re-render with showEducationalCopy=false
    rerender(
      <DeviationCard
        index={6}
        deviation={fhp}
        view={detail.views[fhp.primaryView]}
        showEducationalCopy={false}
      />,
    );
    expect(queryByText(/How does it affect you\?/i)).toBeNull();
    expect(queryByText(/Why did it happen\?/i)).toBeNull();
  });
});

describe('AssessmentReportClient', () => {
  it('renders cover summary, 2x2 plain img grid, 1..10 TOC (no 0. bug), advisories, and verbatim disclaimer', () => {
    const detail = makeDetail('a1', {
      mode: 'all10',
      estimatedCameraRollDeg: 1.8,
      globalWarnings: ['Camera appears tilted ~1.8°; front/back tilt auto-compensated'],
    });

    const { getByText, queryByText, container } = render(
      <AssessmentReportClient initialAssessment={detail} />,
    );

    expect(getByText(/Your posture score is/i)).toBeTruthy();
    expect(getByText(`${detail.overallScore.toFixed(1)}%`)).toBeTruthy();
    expect(getByText(/10 deviations found/i)).toBeTruthy();
    expect(getByText(/10\.\s*Swayback posture/i)).toBeTruthy();
    expect(queryByText(/^0\.\s*Swayback posture/i)).toBeNull();
    expect(getByText(NON_DIAGNOSTIC_DISCLAIMER)).toBeTruthy();
    expect(
      getByText(/Camera appears tilted ~1\.8°; front\/back tilt auto-compensated/i),
    ).toBeTruthy();

    // Compare link points to /compare?b=a1
    const compareLink = container.querySelector('a[href="/compare?b=a1"]');
    expect(compareLink).toBeTruthy();

    // 2x2 overview grid uses plain <img> tags for all 4 views
    const overviewGrid = container.querySelector('[data-testid="photo-overview-grid"]');
    expect(overviewGrid).toBeTruthy();
    const overviewImgs = overviewGrid!.querySelectorAll('img');
    expect(overviewImgs.length).toBe(4);
    const srcs = Array.from(overviewImgs).map((img) => img.getAttribute('src'));
    expect(srcs).toEqual([
      '/img/a1/front.jpg',
      '/img/a1/left_side.jpg',
      '/img/a1/right_side.jpg',
      '/img/a1/back.jpg',
    ]);
  });

  it('toggles Educational Notes visibility and passes showEducationalCopy to lazy exportAssessmentPdf', async () => {
    const detail = makeDetail('a1', { mode: 'all10' });

    const { queryAllByText, getByRole, getByLabelText } = render(
      <AssessmentReportClient initialAssessment={detail} />,
    );

    expect(queryAllByText(/How does it affect you\?/i).length).toBe(10);
    expect(queryAllByText(/Why did it happen\?/i).length).toBe(10);

    // Export PDF with educational notes ON (default)
    fireEvent.click(getByRole('button', { name: /export pdf/i }));
    await waitFor(() =>
      expect(mockExportAssessmentPdf).toHaveBeenCalledWith(detail, {
        showEducationalCopy: true,
      }),
    );

    // Toggle Educational Notes OFF
    fireEvent.click(getByLabelText(/educational notes/i));
    expect(queryAllByText(/How does it affect you\?/i).length).toBe(0);
    expect(queryAllByText(/Why did it happen\?/i).length).toBe(0);

    // Export PDF with educational notes OFF
    fireEvent.click(getByRole('button', { name: /export pdf/i }));
    await waitFor(() =>
      expect(mockExportAssessmentPdf).toHaveBeenCalledWith(detail, {
        showEducationalCopy: false,
      }),
    );
  });

  it('renders collapsible Within normal range accordion for non-detected checks', () => {
    const detail = makeDetail('a-partial', { mode: 'partial', forwardHeadDeg: 16 });
    const normalCount = detail.deviations.filter((d) => !d.detected).length;
    expect(normalCount).toBeGreaterThan(0);

    const { getByRole, queryByTestId, getByTestId } = render(
      <AssessmentReportClient initialAssessment={detail} />,
    );

    const accordionBtn = getByRole('button', {
      name: new RegExp(`Within normal range \\(${normalCount}\\)`, 'i'),
    });
    expect(queryByTestId('within-normal-list')).toBeNull();

    fireEvent.click(accordionBtn);
    expect(getByTestId('within-normal-list')).toBeTruthy();
  });

  it('supports inline Edit Landmarks with live preview, PATCH Save Changes (no upload), and Reset View', async () => {
    const detail = makeDetail('a1', { mode: 'all10', forwardHeadDeg: 15 });
    const updatedDetail = makeDetail('a1', { mode: 'all10', forwardHeadDeg: 10 });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => updatedDetail,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByRole, getByTestId } = render(
      <AssessmentReportClient initialAssessment={detail} />,
    );

    fireEvent.click(getByRole('button', { name: /edit landmarks/i }));
    const drawer = getByTestId('landmark-editor-drawer');
    expect(drawer).toBeTruthy();

    // Nudge Left Shoulder landmark via keyboard arrow key
    const leftShoulderHandle = within(drawer).getByRole('slider', {
      name: /left shoulder/i,
    });
    fireEvent.keyDown(leftShoulderHandle, { key: 'ArrowRight', shiftKey: true });

    // Save Changes sends PATCH without any upload call
    fireEvent.click(within(drawer).getByRole('button', { name: /save changes/i }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments/a1',
        expect.objectContaining({
          method: 'PATCH',
        }),
      ),
    );
    const patchCall = fetchMock.mock.calls[0];
    const patchBody = JSON.parse(patchCall[1].body as string);
    expect(patchBody.manualOverridesByView).toBeDefined();
    expect(patchBody.manualOverridesByView.front).toBeDefined();
    // Ensure zero upload endpoint calls occurred
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/uploads')),
    ).toBe(false);

    // Re-open editor and test Reset View sends { [view]: {} }
    fetchMock.mockClear();
    fireEvent.click(getByRole('button', { name: /edit landmarks/i }));
    const drawer2 = getByTestId('landmark-editor-drawer');
    fireEvent.click(within(drawer2).getByRole('button', { name: /^reset view$/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments/a1',
        expect.objectContaining({
          method: 'PATCH',
        }),
      ),
    );
    const resetBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(resetBody).toEqual({
      manualOverridesByView: {
        front: {},
      },
    });
  });

  it('supports Delete confirmation and redirects to dashboard', async () => {
    const detail = makeDetail('a1', { mode: 'all10' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deleted: true, id: 'a1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByRole } = render(<AssessmentReportClient initialAssessment={detail} />);

    fireEvent.click(getByRole('button', { name: /^delete$/i }));
    fireEvent.click(getByRole('button', { name: /confirm delete/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments/a1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/'));
  });
});

describe('CompareClient', () => {
  it('renders 3 KPI cards, 10-row Deviation Changes table, and clickable Visual Comparison', () => {
    const base = makeDetail('a1', {
      mode: 'all10',
      forwardHeadDeg: 19,
      label: 'Week 1 Baseline',
      takenAt: '2026-12-01T10:00:00.000Z',
    });
    const next = makeDetail('a2', {
      mode: 'all10',
      forwardHeadDeg: 9,
      label: 'Week 4 Follow-up',
      takenAt: '2026-12-27T10:00:00.000Z',
    });
    const cmp = compareAssessments(base, next);
    const summaries = [makeSummary(next), makeSummary(base)];

    const { getByText, getAllByText, getByTestId } = render(
      <CompareClient
        summaries={summaries}
        initialBaseline={base}
        initialFollowUp={next}
        initialComparison={cmp}
      />,
    );

    expect(getByText(/Overall Score/i)).toBeTruthy();
    expect(getByText(/Deviations Found/i)).toBeTruthy();
    expect(getByText(/Biggest Improvement/i)).toBeTruthy();
    expect(getAllByText(/improved/i).length).toBeGreaterThan(0);

    // Table has 10 rows
    const table = getByTestId('deviation-changes-table');
    const rows = table.querySelectorAll('tbody tr');
    expect(rows.length).toBe(10);

    // Click row for Shoulder imbalance and verify Visual Comparison updates
    const shoulderRow = within(table).getByText(/Shoulder imbalance/i).closest('tr')!;
    fireEvent.click(shoulderRow);
    const visualCard = getByTestId('visual-comparison-card');
    expect(within(visualCard).getByText(/Shoulder imbalance/i)).toBeTruthy();
    expect(visualCard.querySelectorAll('img').length).toBe(2);
  });

  it('fetches /api/assessments/compare when switching dropdown selectors', async () => {
    const a1 = makeDetail('a1', { mode: 'all10', forwardHeadDeg: 20, label: 'Run 1' });
    const a2 = makeDetail('a2', { mode: 'all10', forwardHeadDeg: 14, label: 'Run 2' });
    const a3 = makeDetail('a3', { mode: 'all10', forwardHeadDeg: 6, label: 'Run 3' });
    const cmp12 = compareAssessments(a1, a2);
    const cmp13 = compareAssessments(a1, a3);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        baseline: a1,
        followUp: a3,
        comparison: cmp13,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText } = render(
      <CompareClient
        summaries={[makeSummary(a3), makeSummary(a2), makeSummary(a1)]}
        initialBaseline={a1}
        initialFollowUp={a2}
        initialComparison={cmp12}
      />,
    );

    const currentSelect = getByLabelText(/current/i) as HTMLSelectElement;
    fireEvent.change(currentSelect, { target: { value: 'a3' } });

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments/compare?a=a1&b=a3',
        expect.anything(),
      ),
    );
  });

  it('renders clean empty/single-assessment guidance state when user has fewer than 2 assessments', () => {
    const single = makeDetail('only-1', { mode: 'partial', label: 'First Run' });
    const { getByText, container } = render(
      <CompareClient
        summaries={[makeSummary(single)]}
        initialBaseline={null}
        initialFollowUp={null}
        initialComparison={null}
      />,
    );

    expect(getByText(/at least 2 assessments/i)).toBeTruthy();
    expect(container.querySelector('a[href="/assessments/new"]')).toBeTruthy();
  });

  it('supports inline label and notes editing via PATCH without re-uploading', async () => {
    const detail = makeDetail('a1', { mode: 'none', label: 'Initial', notes: '' });
    const updated: AssessmentDetail = {
      ...detail,
      label: 'Week 8 Check-in',
      notes: 'Barefoot on flat floor',
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => updated,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByRole, getByLabelText, getByText } = render(
      <AssessmentReportClient initialAssessment={detail} />,
    );

    expect(getByText(/No significant deviations detected/i)).toBeTruthy();
    expect(getByRole('button', { name: /Within normal range \(10\)/i })).toBeTruthy();

    fireEvent.click(getByRole('button', { name: /edit details/i }));
    fireEvent.change(getByLabelText(/assessment label/i), {
      target: { value: 'Week 8 Check-in' },
    });
    fireEvent.change(getByLabelText(/^notes$/i), {
      target: { value: 'Barefoot on flat floor' },
    });
    fireEvent.click(getByRole('button', { name: /save details/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments/a1',
        expect.objectContaining({ method: 'PATCH' }),
      ),
    );
    await waitFor(() => expect(getByText('Week 8 Check-in')).toBeTruthy());
  });

  it('renders Hebrew report deviation titles, findings, educational copy, and disclaimer under I18nProvider(he)', async () => {
    const { I18nProvider } = await import('../../i18n/I18nProvider');
    const { he } = await import('../../../lib/i18n/he');
    const detail = makeDetail('he-a1', {
      mode: 'all10',
      forwardHeadDeg: 16,
    });

    const { getByText, getAllByText, getByTestId } = render(
      <I18nProvider initialLocale="he">
        <AssessmentReportClient initialAssessment={detail} />
      </I18nProvider>,
    );

    // Cover summary & action labels in Hebrew
    expect(getByText(he.report.scoreHeroLabel)).toBeTruthy();
    expect(getByText(`10 ${he.common.deviationFoundPlural}`)).toBeTruthy();
    expect(getByText(he.report.editLandmarks)).toBeTruthy();
    expect(getByText(he.common.exportPdf)).toBeTruthy();

    // Localized Hebrew deviation titles, finding sentences, panel headers, and educational copy
    const fhpCard = getByTestId('deviation-card-forward_head');
    expect(
      within(fhpCard).getByRole('heading', {
        level: 2,
        name: new RegExp(`6\\.\\s*${he.posture.deviationTitles.forward_head}`),
      }),
    ).toBeTruthy();
    expect(within(fhpCard).getByText(he.posture.findings['forward_head:forward'])).toBeTruthy();
    expect(within(fhpCard).getByText(he.report.deviationCard.idealAlignment)).toBeTruthy();
    expect(within(fhpCard).getByText(he.report.deviationCard.howDoesItAffectYou)).toBeTruthy();
    expect(within(fhpCard).getByText(he.report.deviationCard.whyDidItHappen)).toBeTruthy();
    expect(within(fhpCard).getByText(he.posture.educationalCopy.forward_head.effects[0])).toBeTruthy();
    expect(within(fhpCard).getByText(he.posture.educationalCopy.forward_head.causes[0])).toBeTruthy();

    // AnnotatedPhoto inside DeviationCard stays dir="ltr"
    expect(fhpCard.querySelector('div[dir="ltr"]')).not.toBeNull();

    // Verbatim Hebrew non-diagnostic disclaimer
    expect(getAllByText(he.posture.disclaimer).length).toBeGreaterThan(0);
  });

  it('renders Hebrew CompareClient KPIs, 10-row table, visual comparison, and disclaimer under I18nProvider(he)', async () => {
    const { I18nProvider } = await import('../../i18n/I18nProvider');
    const { he } = await import('../../../lib/i18n/he');
    const base = makeDetail('he-c1', {
      mode: 'all10',
      forwardHeadDeg: 19,
      label: 'בדיקת בסיס',
      takenAt: '2026-12-01T10:00:00.000Z',
    });
    const next = makeDetail('he-c2', {
      mode: 'all10',
      forwardHeadDeg: 9,
      label: 'בדיקת מעקב',
      takenAt: '2026-12-27T10:00:00.000Z',
    });
    const cmp = compareAssessments(base, next);

    const { getByText, getAllByText, getByTestId } = render(
      <I18nProvider initialLocale="he">
        <CompareClient
          summaries={[makeSummary(next), makeSummary(base)]}
          initialBaseline={base}
          initialFollowUp={next}
          initialComparison={cmp}
        />
      </I18nProvider>,
    );

    expect(getByText(he.compare.title)).toBeTruthy();
    expect(getByText(he.compare.overallScore)).toBeTruthy();
    expect(getByText(he.compare.deviationsFound)).toBeTruthy();
    expect(getByText(he.compare.biggestImprovement)).toBeTruthy();
    expect(getAllByText(he.compare.status.improved).length).toBeGreaterThan(0);

    const table = getByTestId('deviation-changes-table');
    expect(within(table).getByText(he.posture.deviationTitles.shoulder_imbalance)).toBeTruthy();
    expect(within(table).getByText(he.posture.deviationTitles.forward_head)).toBeTruthy();

    const visualCard = getByTestId('visual-comparison-card');
    expect(within(visualCard).getByText(he.compare.visualComparison)).toBeTruthy();
    expect(within(visualCard).getByText(he.compare.baselineFinding)).toBeTruthy();
    expect(within(visualCard).getByText(he.compare.currentFinding)).toBeTruthy();
    expect(getByText(he.posture.disclaimer)).toBeTruthy();
  });
});

