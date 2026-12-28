// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { he } from '../../../lib/i18n/he';
import { NewAssessmentWizard } from '../NewAssessmentWizard';
import { makeSyntheticView } from '../../../lib/posture/__tests__/fixtures';
import { deriveFaceBlurBox } from '../../../lib/posture/face-blur';
import { createAssessmentSchema } from '../../../lib/api/assessment-schemas';
import type { BlurBox } from '../../../lib/posture/types';

const detectPoseOnCanvas = vi.fn();
const normalizeImageToCanvas = vi.fn();
const renderBlurredJpeg = vi.fn();
const uploadPhotoBlob = vi.fn();
const routerPush = vi.fn();

vi.mock('../../../lib/cv/pose-detector', () => ({
  detectPoseOnCanvas: (...args: unknown[]) => detectPoseOnCanvas(...args),
}));

vi.mock('../../../lib/cv/image-preprocess', () => ({
  normalizeImageToCanvas: (...args: unknown[]) => normalizeImageToCanvas(...args),
  renderBlurredJpeg: (...args: unknown[]) => renderBlurredJpeg(...args),
}));

vi.mock('../../../lib/storage/client-upload', () => ({
  uploadPhotoBlob: (...args: unknown[]) => uploadPhotoBlob(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, refresh: vi.fn() }),
}));

function mockValidDetections() {
  const frontPose = makeSyntheticView('front');
  const leftPose = makeSyntheticView('left_side');
  const rightPose = makeSyntheticView('right_side');
  const backPose = makeSyntheticView('back');

  detectPoseOnCanvas
    .mockResolvedValueOnce({
      poseCount: 1,
      landmarks: frontPose.autoLandmarks,
      worldLandmarks: frontPose.worldLandmarks,
      delegateUsed: 'CPU',
      modelVariantUsed: 'heavy',
    })
    .mockResolvedValueOnce({
      poseCount: 1,
      landmarks: leftPose.autoLandmarks,
      worldLandmarks: leftPose.worldLandmarks,
      delegateUsed: 'CPU',
      modelVariantUsed: 'heavy',
    })
    .mockResolvedValueOnce({
      poseCount: 1,
      landmarks: rightPose.autoLandmarks,
      worldLandmarks: rightPose.worldLandmarks,
      delegateUsed: 'CPU',
      modelVariantUsed: 'heavy',
    })
    .mockResolvedValueOnce({
      poseCount: 1,
      landmarks: backPose.autoLandmarks,
      worldLandmarks: backPose.worldLandmarks,
      delegateUsed: 'CPU',
      modelVariantUsed: 'heavy',
    });

  return { frontPose, leftPose, rightPose, backPose };
}

function uploadAllFourPhotos(getByLabelText: (matcher: RegExp) => HTMLElement) {
  const labels = [/front photo/i, /left side photo/i, /right side photo/i, /back photo/i];
  for (const label of labels) {
    fireEvent.change(getByLabelText(label), {
      target: { files: [new File(['img-bytes'], 'photo.jpg', { type: 'image/jpeg' })] },
    });
  }
}

describe('NewAssessmentWizard', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    normalizeImageToCanvas.mockResolvedValue({
      canvas: { toDataURL: () => 'data:image/jpeg;base64,AA' } as unknown as HTMLCanvasElement,
      width: 900,
      height: 1200,
    });
    renderBlurredJpeg.mockResolvedValue(new Blob(['blurred'], { type: 'image/jpeg' }));
    uploadPhotoBlob.mockImplementation((_blob: Blob, pathname: string) =>
      Promise.resolve({ pathname, byteSize: 7 }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('defaults Face Blur ON, shows capture tips, re-derives faceBlurBox on front/back swap, and bakes blur strictly before uploading', async () => {
    const frontPose = makeSyntheticView('front');
    const backPose = makeSyntheticView('back');
    const leftPose = makeSyntheticView('left_side');
    const rightPose = makeSyntheticView('right_side');

    // Upload backPose into Front slot and frontPose into Back slot
    detectPoseOnCanvas
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: backPose.autoLandmarks,
        worldLandmarks: backPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: leftPose.autoLandmarks,
        worldLandmarks: leftPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: rightPose.autoLandmarks,
        worldLandmarks: rightPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: frontPose.autoLandmarks,
        worldLandmarks: frontPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'new-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole, getByText } = render(
      <NewAssessmentWizard userId="u1" />,
    );

    // Checklist tips & default Face Blur ON
    expect(getByText(/fitted clothing/i)).toBeTruthy();
    expect(getByText(/bare feet/i)).toBeTruthy();
    expect(getByText(/rear camera \/ non-mirrored/i)).toBeTruthy();
    expect((getByLabelText(/blur face before upload/i) as HTMLInputElement).checked).toBe(true);

    uploadAllFourPhotos(getByLabelText);

    // Swapped front/back shows 1-click swap button and blocks proceeding until fixed
    const swapBtn = await findByRole('button', { name: /swap with back/i });
    const reviewBtnBefore = getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement;
    expect(reviewBtnBefore.disabled).toBe(true);

    fireEvent.click(swapBtn);

    await waitFor(() => {
      const reviewBtn = getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement;
      expect(reviewBtn.disabled).toBe(false);
    });

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));

    // Step 2: Save Assessment
    const saveBtn = await findByRole('button', { name: /save assessment/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    expect(renderBlurredJpeg).toHaveBeenCalledTimes(4);
    expect(uploadPhotoBlob).toHaveBeenCalledTimes(4);

    // Privacy check: 3 non-null BlurBoxes (front, left_side, right_side) and 1 null (back only)
    const blurBoxes = renderBlurredJpeg.mock.calls.map((c) => c[1] as BlurBox | null);
    expect(blurBoxes[0]).not.toBeNull(); // front (swapped from back!)
    expect(blurBoxes[1]).not.toBeNull(); // left_side
    expect(blurBoxes[2]).not.toBeNull(); // right_side
    expect(blurBoxes[3]).toBeNull(); // back

    // Strict call ordering: renderBlurredJpeg BEFORE uploadPhotoBlob for every view
    for (let i = 0; i < 4; i++) {
      expect(renderBlurredJpeg.mock.invocationCallOrder[i]).toBeLessThan(
        uploadPhotoBlob.mock.invocationCallOrder[i],
      );
    }

    // Redirects to the created assessment report
    expect(routerPush).toHaveBeenCalledWith('/assessments/new-1');

    // Payload includes expected pathnames under users/u1/assessments/ and satisfies backend Zod schema
    const postInit = fetchMock.mock.calls[0][1] as RequestInit;
    const postBody = JSON.parse(String(postInit.body));
    const parsed = createAssessmentSchema.safeParse(postBody);
    expect(parsed.success).toBe(true);
    expect(postBody.faceBlurApplied).toBe(true);
    expect(postBody.views.front.blobPathname).toMatch(/^users\/u1\/assessments\/[^/]+\/front\.jpg$/);
    expect(postBody.views.back.faceBlurBox).toBeNull();
    expect(postBody.views.front.faceBlurBox).not.toBeNull();
  });

  it('detects swapped left/right side views, re-derives side blur boxes on swap, and submits label/notes', async () => {
    const frontPose = makeSyntheticView('front');
    const leftPose = makeSyntheticView('left_side');
    const rightPose = makeSyntheticView('right_side');
    const backPose = makeSyntheticView('back');

    // Upload rightPose into Left Side slot and leftPose into Right Side slot
    detectPoseOnCanvas
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: frontPose.autoLandmarks,
        worldLandmarks: frontPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: rightPose.autoLandmarks,
        worldLandmarks: rightPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: leftPose.autoLandmarks,
        worldLandmarks: leftPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: backPose.autoLandmarks,
        worldLandmarks: backPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'side-swap-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole, queryByTestId } = render(
      <NewAssessmentWizard userId="u7" />,
    );
    uploadAllFourPhotos(getByLabelText);

    const swapSideBtn = await findByRole('button', { name: /swap with right side/i });
    fireEvent.click(swapSideBtn);

    await waitFor(() => {
      expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    // Blurred preview overlays exist for front, left_side, right_side — and NEVER for back
    expect(queryByTestId('face-blur-preview-front')).not.toBeNull();
    expect(queryByTestId('face-blur-preview-left_side')).not.toBeNull();
    expect(queryByTestId('face-blur-preview-right_side')).not.toBeNull();
    expect(queryByTestId('face-blur-preview-back')).toBeNull();

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));

    fireEvent.change(getByLabelText(/assessment label/i), {
      target: { value: 'Baseline Check' },
    });
    fireEvent.change(getByLabelText(/notes/i), {
      target: { value: 'Morning bare feet' },
    });

    fireEvent.click(await findByRole('button', { name: /save assessment/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const postBody = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(createAssessmentSchema.safeParse(postBody).success).toBe(true);
    expect(postBody.label).toBe('Baseline Check');
    expect(postBody.notes).toBe('Morning bare feet');
    expect(routerPush).toHaveBeenCalledWith('/assessments/side-swap-1');
  });

  it('recomputes front faceBlurBox when switching frontBlurStyle to eye_strip', async () => {
    const { frontPose } = mockValidDetections();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'eye-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole } = render(<NewAssessmentWizard userId="u2" />);
    uploadAllFourPhotos(getByLabelText);

    await waitFor(() => {
      expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    // Switch front blur style from full_face to eye_strip AFTER photos are loaded
    fireEvent.click(getByRole('button', { name: /eye strip/i }));

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));
    fireEvent.click(await findByRole('button', { name: /save assessment/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const expectedEyeStrip = deriveFaceBlurBox(
      'front',
      frontPose.autoLandmarks,
      900 / 1200,
      'eye_strip',
    );
    const expectedFullFace = deriveFaceBlurBox(
      'front',
      frontPose.autoLandmarks,
      900 / 1200,
      'full_face',
    );
    const actualFrontBox = renderBlurredJpeg.mock.calls[0][1] as BlurBox;
    expect(actualFrontBox).toEqual(expectedEyeStrip);
    expect(actualFrontBox.h).toBeLessThan(expectedFullFace!.h);
  });

  it('updates live score immediately on landmark edit and restores it on Reset landmarks', async () => {
    mockValidDetections();

    const { getByLabelText, getByRole, findByRole, getByTestId } = render(
      <NewAssessmentWizard userId="u3" />,
    );
    uploadAllFourPhotos(getByLabelText);

    await waitFor(() => {
      expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));

    const scoreEl = getByTestId('live-analysis-score');
    expect(scoreEl.textContent).toContain('100');

    // Drag/nudge Left Eye downward repeatedly with Shift+ArrowDown to induce head tilt
    const leftEyeHandle = await findByRole('slider', { name: /left eye/i });
    for (let i = 0; i < 4; i++) {
      fireEvent.keyDown(leftEyeHandle, { key: 'ArrowDown', shiftKey: true });
    }

    await waitFor(() => {
      const updatedScore = parseFloat(getByTestId('live-analysis-score').textContent || '100');
      expect(updatedScore).toBeLessThan(100);
    });

    // Reset landmarks restores neutral 100.0 score
    fireEvent.click(getByRole('button', { name: /^reset landmarks$/i }));
    await waitFor(() => {
      expect(getByTestId('live-analysis-score').textContent).toContain('100');
    });
  });

  it('re-runs normalizeImageToCanvas with flippedHorizontal when toggling Mirror Flip', async () => {
    const frontPose = makeSyntheticView('front');
    detectPoseOnCanvas
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: frontPose.autoLandmarks,
        worldLandmarks: frontPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: frontPose.autoLandmarks,
        worldLandmarks: frontPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      });

    const { getByLabelText, findByTestId } = render(<NewAssessmentWizard userId="u4" />);
    fireEvent.change(getByLabelText(/front photo/i), {
      target: { files: [new File(['img'], 'front.jpg', { type: 'image/jpeg' })] },
    });

    const frontSlotCard = await findByTestId('photo-slot-front');
    await waitFor(() => {
      expect(within(frontSlotCard).getByText(/^valid$/i)).toBeTruthy();
    });

    const flipBtn = within(frontSlotCard).getByRole('button', { name: /mirror flip/i });
    fireEvent.click(flipBtn);

    await waitFor(() => {
      expect(normalizeImageToCanvas).toHaveBeenCalledTimes(2);
    });
    expect(normalizeImageToCanvas).toHaveBeenLastCalledWith(
      expect.any(File),
      expect.objectContaining({ flippedHorizontal: true }),
    );
    expect(detectPoseOnCanvas).toHaveBeenCalledTimes(2);
  });

  it('caches already-uploaded views on partial upload failure so Retry does not re-upload succeeded views', async () => {
    mockValidDetections();

    // First attempt: front & left_side succeed, right_side fails.
    // Retry attempt: right_side & back succeed.
    let rightSideAttempts = 0;
    uploadPhotoBlob.mockImplementation((_blob: Blob, pathname: string) => {
      if (pathname.endsWith('/right_side.jpg') && rightSideAttempts === 0) {
        rightSideAttempts += 1;
        return Promise.reject(new Error('Simulated network hiccup'));
      }
      return Promise.resolve({ pathname, byteSize: 42 });
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'retry-ok' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole, findByText } = render(
      <NewAssessmentWizard userId="u5" />,
    );
    uploadAllFourPhotos(getByLabelText);

    await waitFor(() => {
      expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));
    fireEvent.click(await findByRole('button', { name: /save assessment/i }));

    // Should surface the upload failure and offer Retry Save
    expect(await findByText(/simulated network hiccup/i)).toBeTruthy();
    expect(uploadPhotoBlob).toHaveBeenCalledTimes(3); // front, left_side, failed right_side
    expect(renderBlurredJpeg).toHaveBeenCalledTimes(3);
    expect(fetchMock).not.toHaveBeenCalled();

    const retryBtn = await findByRole('button', { name: /retry save/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assessments',
        expect.objectContaining({ method: 'POST' }),
      );
    });

    // Only right_side and back should have been uploaded on retry (total = 5, NOT 7!)
    expect(uploadPhotoBlob).toHaveBeenCalledTimes(5);
    expect(renderBlurredJpeg).toHaveBeenCalledTimes(5);
    const uploadedPaths = uploadPhotoBlob.mock.calls.map((c) => c[1] as string);
    expect(uploadedPaths.filter((p) => p.endsWith('/front.jpg'))).toHaveLength(1);
    expect(uploadedPaths.filter((p) => p.endsWith('/left_side.jpg'))).toHaveLength(1);
    expect(uploadedPaths.filter((p) => p.endsWith('/right_side.jpg'))).toHaveLength(2);
    expect(uploadedPaths.filter((p) => p.endsWith('/back.jpg'))).toHaveLength(1);
    expect(routerPush).toHaveBeenCalledWith('/assessments/retry-ok');
  });

  it('passes null blurBox for all 4 views when Face Blur is turned OFF', async () => {
    mockValidDetections();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'no-blur-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { getByLabelText, getByRole, findByRole } = render(<NewAssessmentWizard userId="u6" />);

    const blurToggle = getByLabelText(/blur face before upload/i) as HTMLInputElement;
    expect(blurToggle.checked).toBe(true);
    fireEvent.click(blurToggle);
    expect(blurToggle.checked).toBe(false);

    uploadAllFourPhotos(getByLabelText);

    await waitFor(() => {
      expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
        false,
      );
    });

    fireEvent.click(getByRole('button', { name: /review landmarks/i }));
    fireEvent.click(await findByRole('button', { name: /save assessment/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    expect(renderBlurredJpeg).toHaveBeenCalledTimes(4);
    for (const call of renderBlurredJpeg.mock.calls) {
      expect(call[1]).toBeNull();
    }

    const postBody = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(postBody.faceBlurApplied).toBe(false);
  });

  it('renders wizard, checklist, and photo slots in Hebrew while preserving dir="ltr" on the image preview container', async () => {
    const frontPose = makeSyntheticView('front');
    detectPoseOnCanvas.mockResolvedValueOnce({
      poseCount: 1,
      landmarks: frontPose.autoLandmarks,
      worldLandmarks: frontPose.worldLandmarks,
      delegateUsed: 'CPU',
      modelVariantUsed: 'heavy',
    });

    const { getByRole, getByText, getByTestId, findByTestId } = render(
      <I18nProvider initialLocale="he">
        <NewAssessmentWizard userId="u-he" />
      </I18nProvider>,
    );

    expect(getByRole('heading', { name: he.wizard.title })).toBeTruthy();
    expect(getByRole('heading', { name: he.checklist.title })).toBeTruthy();
    expect(getByText(he.checklist.tips.clothing.title)).toBeTruthy();
    expect(getByRole('button', { name: he.wizard.reviewLandmarks })).toBeTruthy();

    const frontCard = getByTestId('photo-slot-front');
    expect(within(frontCard).getByText(he.posture.views.short.front)).toBeTruthy();

    const fileInput = frontCard.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'front.jpg', { type: 'image/jpeg' })] },
    });

    const blurOverlay = await findByTestId('face-blur-preview-front');
    expect(blurOverlay.parentElement?.getAttribute('dir')).toBe('ltr');
  });

  it('auto-crops wide photos onto the user body on-device before blurring and uploading', async () => {
    const drawImage = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage, imageSmoothingEnabled: true }),
          toDataURL: () => 'data:image/jpeg;base64,CROPPED',
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag);
    }) as typeof document.createElement);

    // Wide 1600x1200 photo with a real-like canvas that has getContext
    const frontPose = makeSyntheticView('front', { width: 1600, height: 1200 });
    const leftPose = makeSyntheticView('left_side', { width: 1600, height: 1200 });
    const rightPose = makeSyntheticView('right_side', { width: 1600, height: 1200 });
    const backPose = makeSyntheticView('back', { width: 1600, height: 1200 });

    normalizeImageToCanvas.mockResolvedValue({
      canvas: {
        width: 1600,
        height: 1200,
        getContext: () => ({ drawImage }),
        toDataURL: () => 'data:image/jpeg;base64,RAW',
      } as unknown as HTMLCanvasElement,
      width: 1600,
      height: 1200,
    });

    detectPoseOnCanvas
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: frontPose.autoLandmarks,
        worldLandmarks: frontPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: leftPose.autoLandmarks,
        worldLandmarks: leftPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: rightPose.autoLandmarks,
        worldLandmarks: rightPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      })
      .mockResolvedValueOnce({
        poseCount: 1,
        landmarks: backPose.autoLandmarks,
        worldLandmarks: backPose.worldLandmarks,
        delegateUsed: 'CPU',
        modelVariantUsed: 'heavy',
      });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'cropped-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const { getByLabelText, getByRole, findByRole } = render(<NewAssessmentWizard userId="u-crop" />);
      uploadAllFourPhotos(getByLabelText);

      await waitFor(() => {
        expect((getByRole('button', { name: /review landmarks/i }) as HTMLButtonElement).disabled).toBe(
          false,
        );
      });

      fireEvent.click(getByRole('button', { name: /review landmarks/i }));
      fireEvent.click(await findByRole('button', { name: /save assessment/i }));

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

      const postBody = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
      expect(createAssessmentSchema.safeParse(postBody).success).toBe(true);
      // Width stripped dramatically from 1600px wide room down to tight portrait frame
      expect(postBody.views.front.imageWidth).toBeLessThan(800);
      expect(postBody.views.front.imageWidth).toBeGreaterThanOrEqual(480);
      expect(postBody.views.front.faceBlurBox).not.toBeNull();
      // Cropped canvas was drawn via 9-arg sub-rect drawImage for all 4 views
      expect(drawImage).toHaveBeenCalledTimes(4);
    } finally {
      createElementSpy.mockRestore();
    }
  });
});
