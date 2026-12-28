// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { CANONICAL_DEVIATION_IDS, VIEW_TYPES, type DeviationId } from '@/lib/posture/types';
import {
  getEducationalCopy,
  NON_DIAGNOSTIC_DISCLAIMER,
} from '@/lib/posture/educational-copy';
import { en } from '@/lib/i18n/en';
import { he } from '@/lib/i18n/he';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  LOCALE_METADATA,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  formatLocalizedDate,
  getDirection,
  getLocalizedDeviationTitle,
  getLocalizedEducationalCopy,
  getLocalizedFindingText,
  getLocalizedScoreBandLabel,
  getLocalizedSeverityLabel,
  getLocalizedViewLabel,
  getMessages,
  interpolate,
  isLocale,
  resolveLocale,
} from '@/lib/i18n/locales';
import { getServerLocale } from '@/lib/i18n/server';
import { I18nProvider, useI18n } from '@/components/i18n/I18nProvider';
import { LanguageSwitcher } from '@/components/i18n/LanguageSwitcher';

function collectLeafEntries(
  obj: unknown,
  prefix = '',
): Array<{ path: string; value: string | readonly string[] }> {
  if (typeof obj === 'string') {
    return [{ path: prefix, value: obj }];
  }
  if (Array.isArray(obj)) {
    return [{ path: prefix, value: obj as readonly string[] }];
  }
  if (obj && typeof obj === 'object') {
    const entries: Array<{ path: string; value: string | readonly string[] }> = [];
    for (const [key, val] of Object.entries(obj)) {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      entries.push(...collectLeafEntries(val, nextPath));
    }
    return entries;
  }
  return [];
}

function getValueAtPath(root: unknown, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = root;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function extractPlaceholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

const INVARIANT_HEBREW_ALLOWLIST = new Set([
  'common.appName',
  'common.pdf',
  'common.notAvailable',
  'auth.emailPlaceholder',
]);

describe('i18n dictionaries structural & semantic parity', () => {
  it('ensures every leaf key in en exists in he, is non-empty, has matching array lengths and placeholders', () => {
    const enLeaves = collectLeafEntries(en);
    const heLeaves = collectLeafEntries(he);

    expect(enLeaves.length).toBeGreaterThan(150);
    expect(heLeaves.map((e) => e.path).sort()).toEqual(enLeaves.map((e) => e.path).sort());

    for (const { path, value: enVal } of enLeaves) {
      const heVal = getValueAtPath(he, path);
      expect(heVal, `Missing key in he.ts: ${path}`).toBeDefined();

      if (typeof enVal === 'string') {
        expect(typeof heVal, `Expected string at ${path}`).toBe('string');
        expect(enVal.trim().length, `Empty en value at ${path}`).toBeGreaterThan(0);
        expect((heVal as string).trim().length, `Empty he value at ${path}`).toBeGreaterThan(0);

        // Placeholders like {count}, {view}, {deg} must match across locales
        expect(
          extractPlaceholders(heVal as string),
          `Placeholder mismatch at ${path}`,
        ).toEqual(extractPlaceholders(enVal));

        if (!INVARIANT_HEBREW_ALLOWLIST.has(path)) {
          expect(
            /[\u0590-\u05FF]/.test(heVal as string),
            `Expected Hebrew characters at ${path}, got "${heVal as string}"`,
          ).toBe(true);
        }
      } else {
        expect(Array.isArray(heVal), `Expected array at ${path}`).toBe(true);
        const heArr = heVal as readonly string[];
        expect(heArr.length, `Array length mismatch at ${path}`).toBe(enVal.length);
        for (let i = 0; i < enVal.length; i++) {
          expect(enVal[i].trim().length, `Empty en item at ${path}[${i}]`).toBeGreaterThan(0);
          expect(heArr[i].trim().length, `Empty he item at ${path}[${i}]`).toBeGreaterThan(0);
          expect(
            /[\u0590-\u05FF]/.test(heArr[i]),
            `Expected Hebrew characters at ${path}[${i}]`,
          ).toBe(true);
        }
      }
    }
  });

  it('keeps the English non-diagnostic disclaimer verbatim', () => {
    expect(en.posture.disclaimer).toBe(NON_DIAGNOSTIC_DISCLAIMER);
    expect(en.posture.disclaimer).toBe(
      'This report describes what the camera measured. It is not a medical diagnosis.',
    );
    expect(he.posture.disclaimer).toMatch(/אבחנה רפואית/);
  });

  it('keeps English educational copy verbatim with educational-copy.ts for all deviations and variants', () => {
    const cases: Array<[DeviationId, string]> = [
      ...CANONICAL_DEVIATION_IDS.map((id): [DeviationId, string] => [id, 'neutral']),
      ['knee_alignment', 'valgus'],
      ['knee_alignment', 'valgus_left'],
      ['knee_alignment', 'valgus_right'],
      ['knee_alignment', 'asymmetric'],
      ['forward_head', 'retracted'],
      ['swayback_posture', 'posterior_pelvic_shift'],
    ];

    for (const [id, dir] of cases) {
      const legacy = getEducationalCopy(id, dir);
      const enCopy = getLocalizedEducationalCopy(id, dir, 'en');
      const heCopy = getLocalizedEducationalCopy(id, dir, 'he');

      expect(enCopy.effects).toEqual(legacy.effects);
      expect(enCopy.causes).toEqual(legacy.causes);
      expect(heCopy.effects.length).toBe(legacy.effects.length);
      expect(heCopy.causes.length).toBe(legacy.causes.length);
    }
  });
});

describe('locale helpers and posture localization', () => {
  it('resolves locales, directions, and metadata accurately', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'he']);
    expect(DEFAULT_LOCALE).toBe('en');
    expect(LOCALE_METADATA.en.dir).toBe('ltr');
    expect(LOCALE_METADATA.en.speechLang).toBe('en-US');
    expect(LOCALE_METADATA.en.shortLabel).toBe('EN');
    expect(LOCALE_METADATA.he.dir).toBe('rtl');
    expect(LOCALE_METADATA.he.speechLang).toBe('he-IL');
    expect(LOCALE_METADATA.he.shortLabel).toBe('עב');

    expect(isLocale('en')).toBe(true);
    expect(isLocale('he')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(isLocale(null)).toBe(false);

    expect(resolveLocale('he')).toBe('he');
    expect(resolveLocale('HE')).toBe('he');
    expect(resolveLocale('he-IL')).toBe('he');
    expect(resolveLocale('iw-IL')).toBe('he');
    expect(resolveLocale('en-US')).toBe('en');
    expect(resolveLocale('fr')).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale(null)).toBe('en');

    expect(getDirection('en')).toBe('ltr');
    expect(getDirection('he')).toBe('rtl');
    expect(getMessages('en')).toBe(en);
    expect(getMessages('he')).toBe(he);
  });

  it('interpolates placeholders cleanly and preserves unmatched placeholders', () => {
    expect(interpolate('Hello {name}, {count} items', { name: 'Dana', count: 4 })).toBe(
      'Hello Dana, 4 items',
    );
    expect(interpolate('No params {keep}')).toBe('No params {keep}');
    expect(interpolate('Partial {a} and {b}', { a: 'ok' })).toBe('Partial ok and {b}');
  });

  it('formats dates for en and he and handles invalid dates', () => {
    const enDate = formatLocalizedDate('2026-05-15T12:00:00.000Z', 'en');
    const heDate = formatLocalizedDate('2026-05-15T12:00:00.000Z', 'he');
    expect(enDate).toContain('2026');
    expect(heDate).toContain('2026');
    expect(heDate).not.toBe(enDate);
    expect(formatLocalizedDate('not-a-date', 'en')).toBe('—');
    expect(formatLocalizedDate('not-a-date', 'he')).toBe('—');
  });

  it('localizes views, severities, and score bands in en and he', () => {
    for (const view of VIEW_TYPES) {
      expect(getLocalizedViewLabel(view, 'en')).toBe(en.posture.views.short[view]);
      expect(getLocalizedViewLabel(view, 'en', 'display')).toBe(en.posture.views.display[view]);
      expect(getLocalizedViewLabel(view, 'he')).toBe(he.posture.views.short[view]);
      expect(getLocalizedViewLabel(view, 'he', 'display')).toBe(he.posture.views.display[view]);
    }

    expect(getLocalizedSeverityLabel('normal', 'en')).toBe('Normal');
    expect(getLocalizedSeverityLabel('severe', 'he')).toBe('משמעותי');
    expect(getLocalizedScoreBandLabel('green', 'en')).toBe('Optimal Alignment');
    expect(getLocalizedScoreBandLabel('red', 'he')).toBe('דורש תשומת לב');
  });

  it('localizes all 10 deviations plus opposite/direction-specific titles and findings in en and he', () => {
    const directionMatrix: Array<[DeviationId, string, string]> = [
      ['upper_body_rotation', 'left_forward', 'Upper body rotation'],
      ['upper_body_rotation', 'right_forward', 'Upper body rotation'],
      ['upper_body_rotation', 'neutral', 'Upper body rotation'],
      ['lower_body_rotation', 'right_forward', 'Lower body rotation'],
      ['lower_body_rotation', 'left_forward', 'Lower body rotation'],
      ['lower_body_rotation', 'neutral', 'Lower body rotation'],
      ['thoracic_misalignment', 'right_lean', 'Thoracic misalignment'],
      ['thoracic_misalignment', 'left_lean', 'Thoracic misalignment'],
      ['thoracic_misalignment', 'neutral', 'Thoracic misalignment'],
      ['head_tilt', 'right_tilt', 'Head tilt'],
      ['head_tilt', 'left_tilt', 'Head tilt'],
      ['head_tilt', 'neutral', 'Head tilt'],
      ['rounded_shoulders', 'rounded_forward', 'Rounded shoulders'],
      ['rounded_shoulders', 'neutral', 'Rounded shoulders'],
      ['forward_head', 'forward', 'Forward head position'],
      ['forward_head', 'retracted', 'Forward head position'],
      ['forward_head', 'neutral', 'Forward head position'],
      ['shoulder_imbalance', 'left_higher', 'Shoulder imbalance'],
      ['shoulder_imbalance', 'right_higher', 'Shoulder imbalance'],
      ['shoulder_imbalance', 'neutral', 'Shoulder imbalance'],
      ['hip_imbalance', 'left_higher', 'Hip imbalance'],
      ['hip_imbalance', 'right_higher', 'Hip imbalance'],
      ['hip_imbalance', 'neutral', 'Hip imbalance'],
      ['knee_alignment', 'varus', 'Varus knees'],
      ['knee_alignment', 'varus_left', 'Varus knees'],
      ['knee_alignment', 'varus_right', 'Varus knees'],
      ['knee_alignment', 'valgus', 'Valgus knees'],
      ['knee_alignment', 'valgus_left', 'Valgus knees'],
      ['knee_alignment', 'valgus_right', 'Valgus knees'],
      ['knee_alignment', 'asymmetric', 'Asymmetric knee alignment'],
      ['knee_alignment', 'neutral', 'Knee alignment'],
      ['swayback_posture', 'swayback', 'Swayback posture'],
      ['swayback_posture', 'posterior_pelvic_shift', 'Posterior pelvic shift'],
      ['swayback_posture', 'neutral', 'Swayback posture'],
    ];

    for (const [id, direction, expectedEnTitle] of directionMatrix) {
      expect(getLocalizedDeviationTitle(id, direction, 'en')).toBe(expectedEnTitle);

      const heTitle = getLocalizedDeviationTitle(id, direction, 'he');
      expect(heTitle.length).toBeGreaterThan(0);
      expect(/[\u0590-\u05FF]/.test(heTitle)).toBe(true);

      const enFinding = getLocalizedFindingText(id, direction, 'en', 'FALLBACK');
      const heFinding = getLocalizedFindingText(id, direction, 'he', 'FALLBACK');
      expect(enFinding).not.toBe('FALLBACK');
      expect(heFinding).not.toBe('FALLBACK');
      expect(/[\u0590-\u05FF]/.test(heFinding)).toBe(true);
    }

    // Fallback when unknown direction is passed
    expect(
      getLocalizedFindingText('head_tilt', 'unknown_direction', 'he', 'Fallback message'),
    ).toBe('Fallback message');
  });

  it('defaults getServerLocale safely to en outside a Next.js request scope', async () => {
    await expect(getServerLocale()).resolves.toBe('en');
  });
});

function ContextProbe() {
  const { locale, dir, speechLang, intlLocale, messages } = useI18n();
  return (
    <div>
      <span data-testid="probe-locale">{locale}</span>
      <span data-testid="probe-dir">{dir}</span>
      <span data-testid="probe-speech">{speechLang}</span>
      <span data-testid="probe-intl">{intlLocale}</span>
      <span data-testid="probe-heading">{messages.dashboard.heading}</span>
    </div>
  );
}

describe('I18nProvider and LanguageSwitcher', () => {
  beforeEach(() => {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('provides a safe English default context when rendered without I18nProvider', () => {
    const { getByTestId } = render(<ContextProbe />);
    expect(getByTestId('probe-locale').textContent).toBe('en');
    expect(getByTestId('probe-dir').textContent).toBe('ltr');
    expect(getByTestId('probe-speech').textContent).toBe('en-US');
    expect(getByTestId('probe-intl').textContent).toBe('en-US');
    expect(getByTestId('probe-heading').textContent).toBe('Posture Dashboard');
  });

  it('switches en -> he -> en via LanguageSwitcher and updates DOM dir, lang, cookie, and localStorage', () => {
    const { getByRole, getByTestId } = render(
      <I18nProvider initialLocale="en">
        <LanguageSwitcher />
        <ContextProbe />
      </I18nProvider>,
    );

    const enButton = getByRole('button', { name: 'EN' });
    const heButton = getByRole('button', { name: 'עב' });

    expect(enButton.getAttribute('aria-pressed')).toBe('true');
    expect(heButton.getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');

    // Switch en -> he
    fireEvent.click(heButton);

    expect(getByTestId('probe-locale').textContent).toBe('he');
    expect(getByTestId('probe-dir').textContent).toBe('rtl');
    expect(getByTestId('probe-speech').textContent).toBe('he-IL');
    expect(getByTestId('probe-intl').textContent).toBe('he-IL');
    expect(getByTestId('probe-heading').textContent).toBe(he.dashboard.heading);
    expect(enButton.getAttribute('aria-pressed')).toBe('false');
    expect(heButton.getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('he');
    expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=he`);
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('he');

    // Switch he -> en
    fireEvent.click(enButton);

    expect(getByTestId('probe-locale').textContent).toBe('en');
    expect(getByTestId('probe-dir').textContent).toBe('ltr');
    expect(getByTestId('probe-speech').textContent).toBe('en-US');
    expect(getByTestId('probe-heading').textContent).toBe(en.dashboard.heading);
    expect(enButton.getAttribute('aria-pressed')).toBe('true');
    expect(heButton.getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');
    expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=en`);
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
  });

  it('supports compact LanguageSwitcher variant with initialLocale="he"', () => {
    const { getByRole } = render(
      <I18nProvider initialLocale="he">
        <LanguageSwitcher compact />
      </I18nProvider>,
    );

    const group = getByRole('group', { name: he.common.switchLanguage });
    expect(group.getAttribute('dir')).toBe('ltr');
    expect(getByRole('button', { name: 'עב' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('he');
  });
});
