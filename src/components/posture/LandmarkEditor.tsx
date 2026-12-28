'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useI18n } from '@/components/i18n/I18nProvider';
import { getLocalizedViewLabel, interpolate } from '@/lib/i18n/locales';
import { clamp } from '../../lib/posture/geometry';
import { OVERLAY_STYLE } from '../../lib/posture/overlays';
import {
  DRAGGABLE_LANDMARKS_BY_VIEW,
  type LandmarkIndex,
  type ManualOverride,
  type NormalizedPoint,
  type OverlayPrimitive,
  type ViewType,
} from '../../lib/posture/types';
import { AnnotatedPhoto } from './AnnotatedPhoto';

export const LANDMARK_MIN_BOUND = 0.02;
export const LANDMARK_MAX_BOUND = 0.98;
export const KEYBOARD_STEP = 0.002;
export const KEYBOARD_SHIFT_STEP = 0.01;

export const LANDMARK_LABELS: Record<LandmarkIndex, string> = {
  0: 'Nose',
  1: 'Left Eye (Inner)',
  2: 'Left Eye',
  3: 'Left Eye (Outer)',
  4: 'Right Eye (Inner)',
  5: 'Right Eye',
  6: 'Right Eye (Outer)',
  7: 'Left Ear',
  8: 'Right Ear',
  9: 'Mouth (Left)',
  10: 'Mouth (Right)',
  11: 'Left Shoulder',
  12: 'Right Shoulder',
  13: 'Left Elbow',
  14: 'Right Elbow',
  15: 'Left Wrist',
  16: 'Right Wrist',
  17: 'Left Pinky',
  18: 'Right Pinky',
  19: 'Left Index',
  20: 'Right Index',
  21: 'Left Thumb',
  22: 'Right Thumb',
  23: 'Left Hip',
  24: 'Right Hip',
  25: 'Left Knee',
  26: 'Right Knee',
  27: 'Left Ankle',
  28: 'Right Ankle',
  29: 'Left Heel',
  30: 'Right Heel',
  31: 'Left Foot Index',
  32: 'Right Foot Index',
};

export interface LandmarkEditorProps {
  view: ViewType;
  src: string;
  imageWidth: number;
  imageHeight: number;
  autoLandmarks: NormalizedPoint[];
  manualOverrides: Partial<Record<LandmarkIndex, ManualOverride>>;
  overlays?: OverlayPrimitive[];
  onChange: (nextOverrides: Partial<Record<LandmarkIndex, ManualOverride>>) => void;
  onResetView: () => void;
  className?: string;
}

function round4(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? 0 : rounded;
}

function clampCoord(value: number): number {
  return round4(clamp(value, LANDMARK_MIN_BOUND, LANDMARK_MAX_BOUND));
}

export function LandmarkEditor({
  view,
  src,
  imageWidth,
  imageHeight,
  autoLandmarks,
  manualOverrides,
  overlays = [],
  onChange,
  onResetView,
  className = '',
}: LandmarkEditorProps) {
  const { locale, dir, messages } = useI18n();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<LandmarkIndex | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<LandmarkIndex | null>(null);
  const [focusedIdx, setFocusedIdx] = useState<LandmarkIndex | null>(null);

  const safeWidth = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 900;
  const safeHeight = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 1200;
  const scale = Math.max(safeHeight, 1) / 1000;

  const draggableIndices = DRAGGABLE_LANDMARKS_BY_VIEW[view];
  const overrideCount = draggableIndices.filter((idx) => manualOverrides[idx] !== undefined).length;
  const activeIdx = draggingIdx ?? hoveredIdx ?? focusedIdx;

  const viewTitle = getLocalizedViewLabel(view, locale, 'display');
  const localizedLandmarks = messages.editor.landmarks as Record<string, string>;

  function getLandmarkLabel(idx: LandmarkIndex): string {
    return localizedLandmarks[String(idx)] ?? LANDMARK_LABELS[idx];
  }

  function getEffectivePoint(idx: LandmarkIndex): { x: number; y: number } {
    const ov = manualOverrides[idx];
    if (ov && Number.isFinite(ov.x) && Number.isFinite(ov.y)) {
      return { x: clampCoord(ov.x), y: clampCoord(ov.y) };
    }
    const auto = autoLandmarks[idx];
    return {
      x: clampCoord(auto && Number.isFinite(auto.x) ? auto.x : 0.5),
      y: clampCoord(auto && Number.isFinite(auto.y) ? auto.y : 0.5),
    };
  }

  function updateLandmark(idx: LandmarkIndex, nextX: number, nextY: number) {
    const clamped = {
      x: clampCoord(nextX),
      y: clampCoord(nextY),
    };
    onChange({
      ...manualOverrides,
      [idx]: clamped,
    });
  }

  function updateFromPointer(idx: LandmarkIndex, clientX: number, clientY: number) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    updateLandmark(idx, nx, ny);
  }

  function handlePointerDown(idx: LandmarkIndex, e: PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // jsdom or synthetic pointer events may not support capture
    }
    setDraggingIdx(idx);
    setHoveredIdx(idx);
  }

  function handlePointerMove(idx: LandmarkIndex, e: PointerEvent<HTMLButtonElement>) {
    if (draggingIdx !== idx) return;
    e.preventDefault();
    updateFromPointer(idx, e.clientX, e.clientY);
  }

  function handlePointerUp(idx: LandmarkIndex, e: PointerEvent<HTMLButtonElement>) {
    if (draggingIdx !== idx) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if pointer capture was not active
    }
    setDraggingIdx(null);
  }

  function handleKeyDown(idx: LandmarkIndex, e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? KEYBOARD_SHIFT_STEP : KEYBOARD_STEP;
    const pt = getEffectivePoint(idx);

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        updateLandmark(idx, pt.x - step, pt.y);
        break;
      case 'ArrowRight':
        e.preventDefault();
        updateLandmark(idx, pt.x + step, pt.y);
        break;
      case 'ArrowUp':
        e.preventDefault();
        updateLandmark(idx, pt.x, pt.y - step);
        break;
      case 'ArrowDown':
        e.preventDefault();
        updateLandmark(idx, pt.x, pt.y + step);
        break;
      default:
        break;
    }
  }

  const activePoint = activeIdx !== null ? getEffectivePoint(activeIdx) : null;

  return (
    <div className={`flex flex-col gap-3 ${className}`.trim()}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-900">{viewTitle}</span>
          <span className="text-slate-400">·</span>
          <span>
            {interpolate(messages.editor.keyLandmarksCount, { count: draggableIndices.length })}
            {overrideCount > 0 ? (
              <span className="ms-1.5 inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                {interpolate(messages.common.adjustedCount, { count: overrideCount })}
              </span>
            ) : null}
          </span>
        </div>
        <button
          type="button"
          onClick={onResetView}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        >
          {messages.editor.resetLandmarks}
        </button>
      </div>

      {/* Interactive photo stage — explicitly dir="ltr" so normalized [0,1] coords & pointer math never flip in RTL */}
      <div
        ref={stageRef}
        dir="ltr"
        data-testid="landmark-editor-stage"
        className="relative w-full select-none overflow-hidden rounded-xl border border-slate-200 bg-slate-900/5"
        style={{ aspectRatio: `${safeWidth} / ${safeHeight}` }}
      >
        <AnnotatedPhoto
          src={src}
          alt={interpolate(messages.editor.editorAlt, { view: viewTitle })}
          imageWidth={safeWidth}
          imageHeight={safeHeight}
          overlays={overlays}
          showOverlays={overlays.length > 0}
          className="h-full w-full rounded-none"
        />

        {/* Live crosshair alignment guides when hovering or dragging a landmark */}
        {activePoint !== null ? (
          <svg
            viewBox={`0 0 ${safeWidth} ${safeHeight}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
            preserveAspectRatio="none"
          >
            {/* Vertical alignment guide */}
            <line
              data-testid="landmark-guide-line"
              x1={activePoint.x * safeWidth}
              y1={0}
              x2={activePoint.x * safeWidth}
              y2={safeHeight}
              stroke="#FFFFFF"
              strokeWidth={1.75 * scale}
              strokeDasharray={`${5 * scale} ${5 * scale}`}
              strokeDashoffset={5 * scale}
              opacity={0.9}
            />
            <line
              x1={activePoint.x * safeWidth}
              y1={0}
              x2={activePoint.x * safeWidth}
              y2={safeHeight}
              stroke="#10B981"
              strokeWidth={1.75 * scale}
              strokeDasharray={`${5 * scale} ${5 * scale}`}
              opacity={0.95}
            />
            {/* Horizontal alignment guide */}
            <line
              data-testid="landmark-guide-line"
              x1={0}
              y1={activePoint.y * safeHeight}
              x2={safeWidth}
              y2={activePoint.y * safeHeight}
              stroke="#FFFFFF"
              strokeWidth={1.75 * scale}
              strokeDasharray={`${5 * scale} ${5 * scale}`}
              strokeDashoffset={5 * scale}
              opacity={0.9}
            />
            <line
              x1={0}
              y1={activePoint.y * safeHeight}
              x2={safeWidth}
              y2={activePoint.y * safeHeight}
              stroke="#10B981"
              strokeWidth={1.75 * scale}
              strokeDasharray={`${5 * scale} ${5 * scale}`}
              opacity={0.95}
            />
          </svg>
        ) : null}

        {/* Active anatomical label tooltip */}
        {activeIdx !== null && activePoint !== null ? (
          <div
            role="status"
            aria-live="polite"
            dir={dir}
            className="pointer-events-none absolute left-2.5 top-2.5 z-20 flex items-center gap-2 rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-white shadow-md backdrop-blur-xs"
          >
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor:
                  manualOverrides[activeIdx] !== undefined ? '#10B981' : OVERLAY_STYLE.dotFill,
              }}
            />
            <span>{getLandmarkLabel(activeIdx)}</span>
            <span dir="ltr" className="font-mono text-[11px] text-slate-300">
              {(activePoint.x * 100).toFixed(1)}%, {(activePoint.y * 100).toFixed(1)}%
            </span>
          </div>
        ) : null}

        {/* Draggable landmark handles */}
        {draggableIndices.map((idx) => {
          const pt = getEffectivePoint(idx);
          const isOverridden = manualOverrides[idx] !== undefined;
          const isActive = activeIdx === idx;
          const label = getLandmarkLabel(idx);

          return (
            <button
              key={idx}
              type="button"
              role="slider"
              aria-label={label}
              aria-valuemin={Math.round(LANDMARK_MIN_BOUND * 100)}
              aria-valuemax={Math.round(LANDMARK_MAX_BOUND * 100)}
              aria-valuenow={Math.round(pt.x * 100)}
              aria-valuetext={interpolate(messages.editor.ariaValueText, {
                label,
                x: (pt.x * 100).toFixed(1),
                y: (pt.y * 100).toFixed(1),
              })}
              data-landmark-index={idx}
              onPointerEnter={() => setHoveredIdx(idx)}
              onPointerLeave={() => {
                if (draggingIdx !== idx) {
                  setHoveredIdx((prev) => (prev === idx ? null : prev));
                }
              }}
              onFocus={() => setFocusedIdx(idx)}
              onBlur={() => {
                setFocusedIdx((prev) => (prev === idx ? null : prev));
              }}
              onPointerDown={(e) => handlePointerDown(idx, e)}
              onPointerMove={(e) => handlePointerMove(idx, e)}
              onPointerUp={(e) => handlePointerUp(idx, e)}
              onPointerCancel={(e) => handlePointerUp(idx, e)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              style={{
                left: `${pt.x * 100}%`,
                top: `${pt.y * 100}%`,
              }}
              className="group absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full focus:outline-none active:cursor-grabbing"
            >
              <span
                className={`block rounded-full transition-transform ${
                  isActive ? 'h-4 w-4 scale-110 ring-2 ring-white shadow-md' : 'h-3 w-3 group-hover:scale-110'
                }`}
                style={{
                  backgroundColor: OVERLAY_STYLE.dotFill,
                  borderWidth: '2px',
                  borderStyle: 'solid',
                  borderColor: isOverridden ? '#10B981' : OVERLAY_STYLE.dotStroke,
                }}
              />
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-500">
        {messages.editor.helpText}
      </p>
    </div>
  );
}
