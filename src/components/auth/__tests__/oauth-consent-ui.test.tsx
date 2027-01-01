// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';

const { consentMock } = vi.hoisted(() => ({
  consentMock: vi.fn(),
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    oauth2: {
      consent: (...args: unknown[]) => consentMock(...args),
    },
  },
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

import { I18nProvider } from '@/components/i18n/I18nProvider';
import { OAuthConsentCard } from '../OAuthConsentCard';

beforeEach(() => {
  vi.clearAllMocks();
  consentMock.mockResolvedValue({
    data: { redirect: true, url: 'http://127.0.0.1:45678/callback?code=abc&state=xyz' },
    error: null,
  });
});

afterEach(() => {
  cleanup();
});

describe('OAuthConsentCard', () => {
  it('renders client name, plain-language scopes, keeps posture:photos unchecked by default, and approves posture:read only', async () => {
    const onRedirect = vi.fn();
    const { getByText, getByRole } = render(
      <I18nProvider initialLocale="en">
        <OAuthConsentCard
          clientName="Muse AI"
          clientUri="https://muse.example.com"
          userEmail="alex@example.com"
          requestedScopes={['posture:read', 'posture:photos', 'offline_access']}
          hasSignedQuery={true}
          onRedirect={onRedirect}
        />
      </I18nProvider>,
    );

    expect(getByText(/Muse AI wants to connect to your account/i)).toBeTruthy();
    expect(getByText('alex@example.com')).toBeTruthy();
    expect(getByText(/Read your posture assessments/i)).toBeTruthy();

    const photosCheckbox = getByRole('checkbox', {
      name: /Access assessment photos & landmarks/i,
    }) as HTMLInputElement;
    expect(photosCheckbox.checked).toBe(false);

    fireEvent.click(getByRole('button', { name: /Allow Access/i }));

    await waitFor(() => {
      expect(consentMock).toHaveBeenCalledWith({
        accept: true,
        scope: 'posture:read offline_access',
      });
    });
    expect(onRedirect).toHaveBeenCalledWith('http://127.0.0.1:45678/callback?code=abc&state=xyz');
  });

  it('includes posture:photos when the user explicitly opts in', async () => {
    const onRedirect = vi.fn();
    const { getByRole } = render(
      <I18nProvider initialLocale="en">
        <OAuthConsentCard
          clientName="Muse AI"
          userEmail="alex@example.com"
          requestedScopes={['posture:read', 'posture:photos']}
          hasSignedQuery={true}
          onRedirect={onRedirect}
        />
      </I18nProvider>,
    );

    const photosCheckbox = getByRole('checkbox', {
      name: /Access assessment photos & landmarks/i,
    }) as HTMLInputElement;
    fireEvent.click(photosCheckbox);
    expect(photosCheckbox.checked).toBe(true);

    fireEvent.click(getByRole('button', { name: /Allow Access/i }));

    await waitFor(() => {
      expect(consentMock).toHaveBeenCalledWith({
        accept: true,
        scope: 'posture:read posture:photos',
      });
    });
  });

  it('sends accept: false when the user clicks Deny', async () => {
    const onRedirect = vi.fn();
    consentMock.mockResolvedValueOnce({
      data: { redirect: true, url: 'http://127.0.0.1:45678/callback?error=access_denied' },
      error: null,
    });

    const { getByRole } = render(
      <I18nProvider initialLocale="en">
        <OAuthConsentCard
          clientName="Muse AI"
          userEmail="alex@example.com"
          requestedScopes={['posture:read']}
          hasSignedQuery={true}
          onRedirect={onRedirect}
        />
      </I18nProvider>,
    );

    fireEvent.click(getByRole('button', { name: /Deny/i }));

    await waitFor(() => {
      expect(consentMock).toHaveBeenCalledWith({ accept: false });
    });
    expect(onRedirect).toHaveBeenCalledWith('http://127.0.0.1:45678/callback?error=access_denied');
  });

  it('shows a helpful fallback when opened without a signed OAuth query', () => {
    const { getByText } = render(
      <I18nProvider initialLocale="en">
        <OAuthConsentCard
          clientName=""
          userEmail="alex@example.com"
          requestedScopes={[]}
          hasSignedQuery={false}
        />
      </I18nProvider>,
    );

    expect(getByText(/Authorization request missing/i)).toBeTruthy();
  });
});
