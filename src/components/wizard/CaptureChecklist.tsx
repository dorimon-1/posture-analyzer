'use client';

import { Camera, Footprints, Maximize2, ShieldCheck, Shirt } from 'lucide-react';
import type { FrontBlurStyle } from '../../lib/posture/types';

export interface CaptureChecklistProps {
  faceBlurApplied: boolean;
  frontBlurStyle: FrontBlurStyle;
  onFaceBlurChange: (applied: boolean) => void;
  onFrontBlurStyleChange: (style: FrontBlurStyle) => void;
}

const CAPTURE_TIPS = [
  {
    id: 'clothing',
    title: 'Fitted clothing',
    detail: 'Wear fitted athletic clothes so shoulders, hips, knees, and ankles stay unobstructed.',
    Icon: Shirt,
  },
  {
    id: 'feet',
    title: 'Bare feet pointing straight',
    detail: 'Stand barefoot, hip-width apart, weight evenly distributed with toes pointing straight.',
    Icon: Footprints,
  },
  {
    id: 'camera',
    title: 'Rear camera / non-mirrored',
    detail: 'Use a non-mirrored rear camera on a level tripod at waist-to-chest height.',
    Icon: Camera,
  },
  {
    id: 'framing',
    title: 'Full body & 90° side turns',
    detail: 'Keep your full body head-to-ankle in frame and turn a clean 90° for both side photos.',
    Icon: Maximize2,
  },
] as const;

export function CaptureChecklist({
  faceBlurApplied,
  frontBlurStyle,
  onFaceBlurChange,
  onFrontBlurStyleChange,
}: CaptureChecklistProps) {
  return (
    <section
      aria-label="Capture checklist and privacy controls"
      className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#0F172A]">
            Photo Capture Checklist
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Follow these 4 setup guidelines for reliable, repeatable landmark detection.
          </p>
        </div>

        {/* Client-side privacy control bar */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[#0F172A]">
            <input
              type="checkbox"
              checked={faceBlurApplied}
              onChange={(e) => onFaceBlurChange(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#10B981] focus:ring-2 focus:ring-[#10B981]"
            />
            <ShieldCheck
              className={`h-4 w-4 ${faceBlurApplied ? 'text-[#10B981]' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Blur face before upload</span>
          </label>

          <span
            className={
              faceBlurApplied
                ? 'inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200'
                : 'inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200'
            }
          >
            {faceBlurApplied ? 'Face Blur: ON (applied before upload)' : 'Face Blur: OFF'}
          </span>

          {faceBlurApplied ? (
            <div
              role="group"
              aria-label="Front face blur style"
              className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-0.5 text-[11px]"
            >
              <button
                type="button"
                aria-pressed={frontBlurStyle === 'full_face'}
                onClick={() => onFrontBlurStyleChange('full_face')}
                className={
                  frontBlurStyle === 'full_face'
                    ? 'rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF] transition-colors'
                    : 'rounded-md px-2.5 py-1 font-medium text-[#64748B] transition-colors hover:text-[#0F172A]'
                }
              >
                Full face
              </button>
              <button
                type="button"
                aria-pressed={frontBlurStyle === 'eye_strip'}
                onClick={() => onFrontBlurStyleChange('eye_strip')}
                className={
                  frontBlurStyle === 'eye_strip'
                    ? 'rounded-md bg-[#0F172A] px-2.5 py-1 font-semibold text-[#FFFFFF] transition-colors'
                    : 'rounded-md px-2.5 py-1 font-medium text-[#64748B] transition-colors hover:text-[#0F172A]'
                }
              >
                Eye strip
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CAPTURE_TIPS.map(({ id, title, detail, Icon }) => (
          <div
            key={id}
            className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]">
              <Icon className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#0F172A]">{title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">{detail}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
