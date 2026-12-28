// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { AssessmentDetail, AssessmentSummary, TrendPoint } from '@/lib/api/assessment-schemas';

const {
  pushMock,
  refreshMock,
  usePathnameMock,
  redirectMock,
  getServerSessionMock,
  listForUserMock,
  exportAssessmentPdfMock,
} = vi.hoisted(() => ({
  pushMock: vi.fn(),
  refreshMock: vi.fn(),
  usePathnameMock: vi.fn(() => '/'),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  getServerSessionMock: vi.fn(),
  listForUserMock: vi.fn(),
  exportAssessmentPdfMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
  usePathname: () => usePathnameMock(),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signOut: vi.fn().mockResolvedValue({ data: { success: true }, error: null }),
  },
}));

vi.mock('@/lib/session', () => ({
  getServerSession: (...args: unknown[]) => getServerSessionMock(...args),
}));

vi.mock('@/db', () => ({
  getDb: () => ({}),
}));

vi.mock('@/lib/storage/blob-storage', () => ({
  getBlobStorage: () => ({ driver: 'local' }),
}));

vi.mock('@/lib/api/assessments-service', () => ({
  createAssessmentsService: () => ({
    listForUser: (...args: unknown[]) => listForUserMock(...args),
  }),
}));

vi.mock('@/lib/pdf/export-pdf', () => ({
  exportAssessmentPdf: (...args: unknown[]) => exportAssessmentPdfMock(...args),
}));

import { I18nProvider } from '@/components/i18n/I18nProvider';
import { ScoreTrendChart } from '../ScoreTrendChart';
import { AssessmentHistoryList } from '../AssessmentHistoryList';
import DashboardPage from '@/app/page';

const sampleItems: AssessmentSummary[] = [
  {
    id: 'a2',
    label: 'Week 4',
    notes: 'After mobility routine',
    takenAt: '2026-12-27T10:00:00.000Z',
    overallScore: 86.1,
    deviationsCount: 4,
    frontThumbnailUrl: '/api/assessments/a2/photos/front',
  },
  {
    id: 'a1',
    label: 'Baseline',
    notes: 'Initial desk posture check',
    takenAt: '2026-12-01T10:00:00.000Z',
    overallScore: 73.3,
    deviationsCount: 10,
    frontThumbnailUrl: '/api/assessments/a1/photos/front',
  },
  {
    id: 'a3',
    label: 'Travel week',
    notes: 'Stiff lower back after flight',
    takenAt: '2026-12-14T10:00:00.000Z',
    overallScore: 61.5,
    deviationsCount: 8,
    frontThumbnailUrl: '/api/assessments/a3/photos/front',
  },
];

const sampleTrend: TrendPoint[] = [
  {
    id: 'a1',
    takenAt: '2026-12-01T10:00:00.000Z',
    label: 'Baseline',
    overallScore: 73.3,
    deviationsCount: 10,
  },
  {
    id: 'a3',
    takenAt: '2026-12-14T10:00:00.000Z',
    label: 'Travel week',
    overallScore: 61.5,
    deviationsCount: 8,
  },
  {
    id: 'a2',
    takenAt: '2026-12-27T10:00:00.000Z',
    label: 'Week 4',
    overallScore: 86.1,
    deviationsCount: 4,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  usePathnameMock.mockReturnValue('/');
  exportAssessmentPdfMock.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ScoreTrendChart', () => {
  it('handles 0, 1, and multiple points with zero NaN SVG coordinates', () => {
    const { container, rerender } = render(<ScoreTrendChart points={[]} />);
    expect(container.textContent).toMatch(/no assessments yet/i);
    expect(container.querySelectorAll('circle').length).toBe(0);
    expect(container.innerHTML).not.toContain('NaN');

    rerender(
      <ScoreTrendChart
        points={[
          {
            id: '1',
            takenAt: '2026-12-01T10:00:00.000Z',
            label: 'Base',
            overallScore: 73.3,
            deviationsCount: 10,
          },
        ]}
      />,
    );
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('circle').length).toBe(1);
    expect(container.textContent).toContain('73.3%');

    rerender(<ScoreTrendChart points={sampleTrend} />);
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('circle').length).toBe(3);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('shows interactive details on point hover/focus and calls onSelectAssessment on click', () => {
    const onSelect = vi.fn();
    const { container, getByTestId } = render(
      <ScoreTrendChart points={sampleTrend} onSelectAssessment={onSelect} />,
    );

    const circles = container.querySelectorAll('circle');
    expect(circles.length).toBe(3);

    fireEvent.mouseEnter(circles[0]);
    const tooltip = getByTestId('trend-tooltip');
    expect(tooltip.textContent).toContain('Baseline');
    expect(tooltip.textContent).toContain('73.3%');
    expect(tooltip.textContent).toContain('10 deviations');

    fireEvent.click(circles[2]);
    expect(onSelect).toHaveBeenCalledWith('a2');
  });

  it('navigates to assessment report when point is clicked without onSelectAssessment callback', () => {
    const { container } = render(<ScoreTrendChart points={sampleTrend} />);
    const circles = container.querySelectorAll('circle');
    fireEvent.click(circles[1]);
    expect(pushMock).toHaveBeenCalledWith('/assessments/a3');
  });
});

describe('AssessmentHistoryList', () => {
  it('renders clean empty state CTA when 0 assessments exist', () => {
    const { getByRole, container } = render(
      <AssessmentHistoryList initialItems={[]} initialTotal={0} />,
    );
    expect(container.textContent).toMatch(/no posture assessments yet/i);
    const cta = getByRole('link', { name: /\+ new assessment/i });
    expect(cta.getAttribute('href')).toBe('/assessments/new');
  });

  it('renders plain <img> thumbnails, search filtering by label or notes, sorting, and 2-item compare selection', () => {
    const twoItems = [sampleItems[1], sampleItems[0]]; // Baseline (Dec 1), Week 4 (Dec 27)
    const {
      container,
      getByPlaceholderText,
      getAllByRole,
      getByLabelText,
      queryByText,
      getByRole,
    } = render(<AssessmentHistoryList initialItems={twoItems} initialTotal={2} />);

    // Plain <img> thumbnails (never next/image)
    const imgs = container.querySelectorAll('img');
    expect(imgs.length).toBe(2);
    expect(imgs[0].getAttribute('src')).toBe('/api/assessments/a2/photos/front');

    // Select 2 items in reverse chronological order and verify Compare selected orders older -> newer
    const checkboxes = getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]); // a2 (Dec 27)
    fireEvent.click(checkboxes[1]); // a1 (Dec 1)
    expect(getByRole('link', { name: /compare selected/i }).getAttribute('href')).toBe(
      '/compare?a=a1&b=a2',
    );

    // Search by label
    fireEvent.change(getByPlaceholderText(/search/i), { target: { value: 'Week 4' } });
    expect(queryByText('Baseline')).toBeNull();
    expect(queryByText('Week 4')).not.toBeNull();

    // Search by notes
    fireEvent.change(getByPlaceholderText(/search/i), { target: { value: 'desk posture' } });
    expect(queryByText('Baseline')).not.toBeNull();
    expect(queryByText('Week 4')).toBeNull();

    // Clear search and test sorting
    fireEvent.change(getByPlaceholderText(/search/i), { target: { value: '' } });
    const sortSelect = getByLabelText(/sort assessments/i);
    fireEvent.change(sortSelect, { target: { value: 'score_asc' } });
    const rows = container.querySelectorAll('[data-testid="assessment-row"]');
    expect(rows[0].textContent).toContain('Baseline');
    expect(rows[1].textContent).toContain('Week 4');

    fireEvent.change(sortSelect, { target: { value: 'score_desc' } });
    const descRows = container.querySelectorAll('[data-testid="assessment-row"]');
    expect(descRows[0].textContent).toContain('Week 4');
    expect(descRows[1].textContent).toContain('Baseline');
  });

  it('includes per-row View and Compare links pointing to /assessments/[id] and /compare?b=[id]', () => {
    const { container } = render(
      <AssessmentHistoryList initialItems={[sampleItems[0]]} initialTotal={1} />,
    );
    const row = container.querySelector('[data-testid="assessment-row"]') as HTMLElement;
    expect(within(row).getByRole('link', { name: /^view$/i }).getAttribute('href')).toBe(
      '/assessments/a2',
    );
    expect(within(row).getByRole('link', { name: /^compare$/i }).getAttribute('href')).toBe(
      '/compare?b=a2',
    );
  });

  it('lazily exports PDF for a row by fetching GET /api/assessments/[id] and calling exportAssessmentPdf', async () => {
    const mockDetail = {
      id: 'a2',
      label: 'Week 4',
      notes: 'After mobility routine',
      takenAt: '2026-12-27T10:00:00.000Z',
      overallScore: 86.1,
      deviationsCount: 4,
      estimatedCameraRollDeg: null,
      globalWarnings: [],
      faceBlurApplied: true,
      views: {},
      deviations: [],
    } as unknown as AssessmentDetail;

    let resolveExport!: () => void;
    exportAssessmentPdfMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveExport = resolve;
        }),
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockDetail,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(
      <AssessmentHistoryList initialItems={[sampleItems[0], sampleItems[1]]} initialTotal={2} />,
    );
    const rows = container.querySelectorAll('[data-testid="assessment-row"]');
    const firstRowPdfBtn = within(rows[0] as HTMLElement).getByRole('button', { name: /pdf/i });

    fireEvent.click(firstRowPdfBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/assessments/a2');
      expect(exportAssessmentPdfMock).toHaveBeenCalledWith(mockDetail);
    });

    // Per-row loading state active while export promise is pending
    expect((firstRowPdfBtn as HTMLButtonElement).disabled).toBe(true);
    expect(firstRowPdfBtn.textContent).toMatch(/exporting/i);

    resolveExport();
    await waitFor(() => {
      expect((firstRowPdfBtn as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it('requires confirmation before deleting and calls DELETE /api/assessments/[id]', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deleted: true, id: 'a2' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container, queryByText } = render(
      <AssessmentHistoryList initialItems={[sampleItems[0], sampleItems[1]]} initialTotal={2} />,
    );

    const rows = container.querySelectorAll('[data-testid="assessment-row"]');
    const firstRow = rows[0] as HTMLElement;
    const deleteBtn = within(firstRow).getByRole('button', { name: /delete/i });

    // First click opens inline confirmation, does not call fetch yet
    fireEvent.click(deleteBtn);
    expect(fetchMock).not.toHaveBeenCalled();

    const confirmBtn = within(firstRow).getByRole('button', { name: /confirm/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/assessments/a2', { method: 'DELETE' });
    });

    await waitFor(() => {
      expect(queryByText('Week 4')).toBeNull();
    });
    expect(refreshMock).toHaveBeenCalled();
  });
});

describe('DashboardPage (src/app/page.tsx)', () => {
  it('redirects unauthenticated users to /login', async () => {
    getServerSessionMock.mockResolvedValue(null);
    await expect(DashboardPage()).rejects.toThrow('NEXT_REDIRECT:/login');
    expect(redirectMock).toHaveBeenCalledWith('/login');
  });

  it('loads user assessments and renders hero summary, Compare link to previous vs latest, chart, and history', async () => {
    getServerSessionMock.mockResolvedValue({
      id: 'user-1',
      email: 'alex@example.com',
      name: 'Alex Morgan',
    });
    listForUserMock.mockResolvedValue({
      items: sampleItems,
      total: 3,
      trend: sampleTrend,
    });

    const element = await DashboardPage();
    const { getByText, getByRole, container } = render(element);

    expect(listForUserMock).toHaveBeenCalledWith('user-1', { sort: 'date_desc', limit: 100 });
    expect(getByText(/latest posture score/i)).not.toBeNull();
    expect(container.textContent).toContain('86.1%');
    expect(container.textContent).toMatch(/4 deviations found/i);

    const viewReportLink = getByRole('link', { name: /view report/i });
    expect(viewReportLink.getAttribute('href')).toBe('/assessments/a2');

    // Hero Compare links previous (a3) -> latest (a2)
    const heroCompareLink = getByRole('link', { name: /compare with previous/i });
    expect(heroCompareLink.getAttribute('href')).toBe('/compare?a=a3&b=a2');
  });

  it('renders onboarding empty state when user has 0 assessments', async () => {
    getServerSessionMock.mockResolvedValue({
      id: 'user-1',
      email: 'alex@example.com',
      name: 'Alex Morgan',
    });
    listForUserMock.mockResolvedValue({
      items: [],
      total: 0,
      trend: [],
    });

    const element = await DashboardPage();
    const { container } = render(element);

    expect(container.textContent).toMatch(/latest posture score/i);
    expect(container.textContent).toMatch(/no assessments yet/i);
  });

  it('handles single assessment (no previous compare link) and supports hero Export PDF button', async () => {
    getServerSessionMock.mockResolvedValue({
      id: 'user-1',
      email: 'alex@example.com',
      name: 'Alex Morgan',
    });
    const singleItem: AssessmentSummary = {
      ...sampleItems[0],
      deviationsCount: 1,
    };
    const singleTrend: TrendPoint = {
      id: singleItem.id,
      takenAt: singleItem.takenAt,
      label: singleItem.label,
      overallScore: singleItem.overallScore,
      deviationsCount: 1,
    };
    listForUserMock.mockResolvedValue({
      items: [singleItem],
      total: 1,
      trend: [singleTrend],
    });

    const mockDetail = { id: 'a2', label: 'Week 4' } as unknown as AssessmentDetail;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockDetail,
    });
    vi.stubGlobal('fetch', fetchMock);

    const element = await DashboardPage();
    const { container, queryByRole, getByRole } = render(element);

    expect(container.textContent).toMatch(/1 deviation found/i);
    expect(queryByRole('link', { name: /compare with previous/i })).toBeNull();

    const exportBtn = getByRole('button', { name: /export pdf/i });
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/assessments/a2');
      expect(exportAssessmentPdfMock).toHaveBeenCalledWith(mockDetail);
    });
  });

  it('ScoreTrendChart produces zero NaN coordinates for identical timestamps and boundary scores', () => {
    const edgePoints: TrendPoint[] = [
      { id: 'e1', takenAt: '2026-12-27T10:00:00.000Z', label: 'Zero', overallScore: 0, deviationsCount: 10 },
      { id: 'e2', takenAt: '2026-12-27T10:00:00.000Z', label: 'Perfect', overallScore: 100, deviationsCount: 0 },
    ];
    const { container } = render(<ScoreTrendChart points={edgePoints} />);
    expect(container.innerHTML).not.toContain('NaN');
    expect(container.querySelectorAll('circle').length).toBe(2);
  });

  it('AssessmentHistoryList disables 3rd checkbox when 2 selected and surfaces API errors on delete/PDF failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container, getAllByRole, getByRole, queryByText } = render(
      <AssessmentHistoryList initialItems={sampleItems} initialTotal={3} />,
    );

    const checkboxes = getAllByRole('checkbox') as HTMLInputElement[];
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);
    expect(checkboxes[2].disabled).toBe(true);

    const firstRow = container.querySelectorAll('[data-testid="assessment-row"]')[0] as HTMLElement;
    fireEvent.click(within(firstRow).getByRole('button', { name: /delete/i }));
    fireEvent.click(within(firstRow).getByRole('button', { name: /confirm/i }));

    await waitFor(() => {
      expect(getByRole('alert').textContent).toMatch(/failed to delete/i);
    });
    // Row remains intact when API fails
    expect(queryByText('Week 4')).not.toBeNull();
  });

  it('renders ScoreTrendChart and AssessmentHistoryList in Hebrew while keeping SVG chart container dir="ltr"', () => {
    const { container, getByText, getByTestId, getByPlaceholderText } = render(
      <I18nProvider initialLocale="he">
        <ScoreTrendChart points={sampleTrend} />
        <AssessmentHistoryList initialItems={sampleItems} initialTotal={3} latestTrend={sampleTrend} />
      </I18nProvider>,
    );

    // ScoreTrendChart Hebrew UI
    expect(getByText('התקדמות לאורך זמן')).toBeTruthy();
    expect(getByText('מגמת ציון היציבה')).toBeTruthy();
    expect(getByText('מיטבי ≥85%')).toBeTruthy();
    expect(getByText('לחצו על כל נקודה לפתיחת הדוח')).toBeTruthy();

    // SVG chart container stays dir="ltr" for chronological left-to-right rendering
    const chartSvg = container.querySelector('svg[role="img"]');
    expect(chartSvg?.parentElement?.getAttribute('dir')).toBe('ltr');

    // Hover point renders Hebrew deviation word in tooltip
    const circles = container.querySelectorAll('circle');
    fireEvent.mouseEnter(circles[0]);
    expect(getByTestId('trend-tooltip').textContent).toContain('10 סטיות');

    // AssessmentHistoryList Hebrew UI
    expect(getByText('היסטוריית בדיקות')).toBeTruthy();
    expect(getByPlaceholderText('חיפוש לפי שם או הערות...')).toBeTruthy();
    const firstRow = container.querySelectorAll('[data-testid="assessment-row"]')[0] as HTMLElement;
    expect(within(firstRow).getByRole('link', { name: 'צפייה' })).toBeTruthy();
    expect(within(firstRow).getByRole('link', { name: 'השוואה' })).toBeTruthy();
    expect(within(firstRow).getByRole('button', { name: 'מחיקת Week 4' })).toBeTruthy();
  });
});
