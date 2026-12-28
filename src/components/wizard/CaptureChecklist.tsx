'use client';

import { Camera, Footprints, Maximize2, ShieldCheck, Shirt } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';
import type { FrontBlurStyle } from '../../lib/posture/types';

export interface CaptureChecklistProps {
  faceBlurApplied: boolean;
  frontBlurStyle: FrontBlurStyle;
  onFaceBlurChange: (applied: boolean) => void;
  onFrontBlurStyleChange: (style: FrontBlurStyle) => void;
}

const CAPTURE_TIP_ITEMS = [
  { id: 'clothing', Icon: Shirt },
  { id: 'feet', Icon: Footprints },
  { id: 'camera', Icon: Camera },
  { id: 'framing', Icon: Maximize2 },
] as const;

export function CaptureChecklist({
  faceBlurApplied,
  frontBlurStyle,
  onFaceBlurChange,
  onFrontBlurStyleChange,
}: CaptureChecklistProps) {
  const { messages } = useI18n();
  const t = messages.checklist;

  return (
    <section
      aria-label={t.sectionAria}
      className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-xs"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#0F172A]">{t.title}</h2>
          <p className="mt-0.5 text-xs text-[#64748B]">{t.subtitle}</p>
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
            <span>{t.blurFaceLabel}</span>
          </label>

          <span
            className={
              faceBlurApplied
                ? 'inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200'
                : 'inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200'
            }
          >
            {faceBlurApplied ? t.faceBlurOn : t.faceBlurOff}
          </span>

          {faceBlurApplied ? (
            <div
              role="group"
              aria-label={t.blurStyleAria}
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
                {t.fullFace}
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
                {t.eyeStrip}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {CAPTURE_TIP_ITEMS.map(({ id, Icon }) => {
          const tip = t.tips[id];
          return (
            <div
              key={id}
              className="flex items-start gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"
            >
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]">
                <Icon className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0F172A]">{tip.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[#64748B]">{tip.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
