import { describe, it, expect } from 'vitest';
import {
  evaluateLiveScanFrame,
  evaluatePhoneLevel,
} from '../live-scan-guide';
import { makeSyntheticView } from './fixtures';
import type { NormalizedPoint } from '../types';

const buildNeutralFrontView = () => makeSyntheticView('front');
const buildNeutralLeftSideView = () => makeSyntheticView('left_side');
const buildNeutralBackView = () => makeSyntheticView('back');
const buildNeutralRightSideView = () => makeSyntheticView('right_side');

function shiftLandmarks(
  lm: NormalizedPoint[],
  dx: number,
  dy: number,
): NormalizedPoint[] {
  return lm.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
}

function scaleLandmarks(
  lm: NormalizedPoint[],
  factor: number,
): NormalizedPoint[] {
  return lm.map((p) => ({
    ...p,
    x: 0.5 + (p.x - 0.5) * factor,
    y: 0.5 + (p.y - 0.5) * factor,
  }));
}

describe('evaluatePhoneLevel', () => {
  it('marks upright phone (beta ~90, gamma ~0) as level', () => {
    const res = evaluatePhoneLevel(90, 1);
    expect(res.isLevel).toBe(true);
    expect(res.pitchOk).toBe(true);
    expect(res.rollOk).toBe(true);
    expect(res.guidance).toMatch(/level|ready/i);
  });

  it('guides user to tilt forward when leaning backward (beta < 82)', () => {
    const res = evaluatePhoneLevel(72, 0);
    expect(res.isLevel).toBe(false);
    expect(res.pitchOk).toBe(false);
    expect(res.guidance).toMatch(/upright|forward/i);
  });

  it('guides user to tilt back when leaning forward (beta > 98)', () => {
    const res = evaluatePhoneLevel(106, 0);
    expect(res.isLevel).toBe(false);
    expect(res.pitchOk).toBe(false);
    expect(res.guidance).toMatch(/back/i);
  });

  it('guides user to straighten sideways roll when |gamma| > 6', () => {
    const res = evaluatePhoneLevel(90, 11);
    expect(res.isLevel).toBe(false);
    expect(res.rollOk).toBe(false);
    expect(res.guidance).toMatch(/straighten|level/i);
  });

  it('handles unavailable sensors gracefully', () => {
    const res = evaluatePhoneLevel(null, null);
    expect(res.hasSensor).toBe(false);
    expect(res.isLevel).toBe(true);
  });
});

describe('evaluateLiveScanFrame', () => {
  it('returns no_person when poseCount is 0', () => {
    const res = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 0,
      landmarks: [],
      worldLandmarks: [],
      imageWidth: 480,
      imageHeight: 640,
      prevLandmarks: null,
    });
    expect(res.status).toBe('no_person');
    expect(res.isReadyToCount).toBe(false);
  });

  it('returns multiple_people when poseCount > 1', () => {
    const front = buildNeutralFrontView();
    const res = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 2,
      landmarks: front.autoLandmarks,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: front.autoLandmarks,
    });
    expect(res.status).toBe('multiple_people');
    expect(res.isReadyToCount).toBe(false);
  });

  it('asks user to step back when ankles are cropped near bottom border', () => {
    const front = buildNeutralFrontView();
    const cropped = shiftLandmarks(front.autoLandmarks, 0, 0.14);
    const res = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 1,
      landmarks: cropped,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: cropped,
    });
    expect(res.status).toBe('step_back');
    expect(res.isReadyToCount).toBe(false);
    expect(res.headline).toMatch(/step back/i);
  });

  it('asks user to step closer when body span is too small', () => {
    const front = buildNeutralFrontView();
    const tiny = scaleLandmarks(front.autoLandmarks, 0.42);
    const res = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 1,
      landmarks: tiny,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: tiny,
    });
    expect(res.status).toBe('step_closer');
    expect(res.isReadyToCount).toBe(false);
  });

  it('guides centering with anatomically correct left/right direction for front and back', () => {
    const front = buildNeutralFrontView();
    // In unmirrored front view, x < 0.28 means user is shifted toward their anatomical right -> move left
    const shiftedLeftEdge = shiftLandmarks(front.autoLandmarks, -0.26, 0);
    const resFront = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 1,
      landmarks: shiftedLeftEdge,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: shiftedLeftEdge,
    });
    expect(resFront.status).toBe('center_body');
    expect(resFront.headline).toMatch(/left/i);

    const back = buildNeutralBackView();
    // In back view, x < 0.28 means user is shifted toward their anatomical left -> move right
    const shiftedBackLeftEdge = shiftLandmarks(back.autoLandmarks, -0.26, 0);
    const resBack = evaluateLiveScanFrame({
      expectedView: 'back',
      poseCount: 1,
      landmarks: shiftedBackLeftEdge,
      worldLandmarks: back.worldLandmarks,
      imageWidth: back.imageWidth,
      imageHeight: back.imageHeight,
      prevLandmarks: shiftedBackLeftEdge,
    });
    expect(resBack.status).toBe('center_body');
    expect(resBack.headline).toMatch(/right/i);
  });

  it('returns wrong_facing when facing front while left_side is expected', () => {
    const front = buildNeutralFrontView();
    const res = evaluateLiveScanFrame({
      expectedView: 'left_side',
      poseCount: 1,
      landmarks: front.autoLandmarks,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: front.autoLandmarks,
    });
    expect(res.status).toBe('wrong_facing');
    expect(res.isReadyToCount).toBe(false);
    expect(res.headline).toMatch(/left side/i);
  });

  it('returns hold_still when landmarks moved significantly since previous frame', () => {
    const front = buildNeutralFrontView();
    const moved = shiftLandmarks(front.autoLandmarks, 0.04, 0);
    const res = evaluateLiveScanFrame({
      expectedView: 'front',
      poseCount: 1,
      landmarks: moved,
      worldLandmarks: front.worldLandmarks,
      imageWidth: front.imageWidth,
      imageHeight: front.imageHeight,
      prevLandmarks: front.autoLandmarks,
    });
    expect(res.status).toBe('hold_still');
    expect(res.isReadyToCount).toBe(false);
  });

  it('returns ready for all 4 neutral aligned stationary views', () => {
    const views = [
      buildNeutralFrontView(),
      buildNeutralLeftSideView(),
      buildNeutralBackView(),
      buildNeutralRightSideView(),
    ];

    for (const v of views) {
      const res = evaluateLiveScanFrame({
        expectedView: v.view,
        poseCount: 1,
        landmarks: v.autoLandmarks,
        worldLandmarks: v.worldLandmarks,
        imageWidth: v.imageWidth,
        imageHeight: v.imageHeight,
        prevLandmarks: v.autoLandmarks,
      });
      expect(res.status).toBe('ready');
      expect(res.isReadyToCount).toBe(true);
      expect(res.checks).toEqual({
        inFrame: true,
        distanceOk: true,
        centered: true,
        facingOk: true,
        still: true,
      });
    }
  });
});
