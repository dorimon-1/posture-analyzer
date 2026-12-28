// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';

const {
  signInEmailMock,
  signInSocialMock,
  signUpEmailMock,
  signOutMock,
  pushMock,
  refreshMock,
  usePathnameMock,
  redirectMock,
  getServerSessionMock,
  getEnabledOAuthProvidersMock,
} = vi.hoisted(() => ({
  signInEmailMock: vi.fn(),
  signInSocialMock: vi.fn(),
  signUpEmailMock: vi.fn(),
  signOutMock: vi.fn(),
  pushMock: vi.fn(),
  refreshMock: vi.fn(),
  usePathnameMock: vi.fn(() => '/'),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  getServerSessionMock: vi.fn(),
  getEnabledOAuthProvidersMock: vi.fn(),
}));

vi.mock('@/lib/auth-client', () => ({
  authClient: {
    signIn: {
      email: (...args: unknown[]) => signInEmailMock(...args),
      social: (...args: unknown[]) => signInSocialMock(...args),
    },
    signUp: {
      email: (...args: unknown[]) => signUpEmailMock(...args),
    },
    signOut: (...args: unknown[]) => signOutMock(...args),
  },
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

vi.mock('@/lib/session', () => ({
  getServerSession: (...args: unknown[]) => getServerSessionMock(...args),
}));

vi.mock('@/lib/auth', () => ({
  getEnabledOAuthProviders: (...args: unknown[]) => getEnabledOAuthProvidersMock(...args),
}));

import { I18nProvider } from '@/components/i18n/I18nProvider';
import { AuthForm, sanitizeNextPath } from '../AuthForm';
import { AppHeader } from '../../layout/AppHeader';
import LoginPage from '../../../app/(auth)/login/page';
import SignupPage from '../../../app/(auth)/signup/page';

beforeEach(() => {
  vi.clearAllMocks();
  signInEmailMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  signInSocialMock.mockResolvedValue({ data: {}, error: null });
  signUpEmailMock.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  signOutMock.mockResolvedValue({ data: { success: true }, error: null });
  usePathnameMock.mockReturnValue('/');
  getServerSessionMock.mockResolvedValue(null);
  getEnabledOAuthProvidersMock.mockReturnValue({ google: false, github: false });
});

afterEach(() => {
  cleanup();
});

describe('sanitizeNextPath', () => {
  it('allows safe internal paths and rejects open redirects or auth loops', () => {
    expect(sanitizeNextPath('/assessments/new')).toBe('/assessments/new');
    expect(sanitizeNextPath('/compare?a=1&b=2')).toBe('/compare?a=1&b=2');
    expect(sanitizeNextPath(undefined)).toBe('/');
    expect(sanitizeNextPath('')).toBe('/');
    expect(sanitizeNextPath('https://evil.example/phish')).toBe('/');
    expect(sanitizeNextPath('//evil.example')).toBe('/');
    expect(sanitizeNextPath('/login')).toBe('/');
    expect(sanitizeNextPath('/signup')).toBe('/');
  });
});

describe('AuthForm', () => {
  it('hides OAuth buttons when disabled and renders only enabled providers', () => {
    const { queryByRole, rerender } = render(
      <AuthForm mode="login" enabledOAuth={{ google: false, github: false }} />,
    );
    expect(queryByRole('button', { name: /google/i })).toBeNull();
    expect(queryByRole('button', { name: /github/i })).toBeNull();

    rerender(<AuthForm mode="login" enabledOAuth={{ google: true, github: false }} />);
    expect(queryByRole('button', { name: /google/i })).not.toBeNull();
    expect(queryByRole('button', { name: /github/i })).toBeNull();

    rerender(<AuthForm mode="login" enabledOAuth={{ google: false, github: true }} />);
    expect(queryByRole('button', { name: /google/i })).toBeNull();
    expect(queryByRole('button', { name: /github/i })).not.toBeNull();

    rerender(<AuthForm mode="login" enabledOAuth={{ google: true, github: true }} />);
    expect(queryByRole('button', { name: /google/i })).not.toBeNull();
    expect(queryByRole('button', { name: /github/i })).not.toBeNull();
  });

  it('triggers Better Auth social sign-in when OAuth buttons are clicked', async () => {
    const { getByRole } = render(
      <AuthForm
        mode="login"
        enabledOAuth={{ google: true, github: true }}
        nextPath="/assessments/new"
      />,
    );

    fireEvent.click(getByRole('button', { name: /google/i }));
    await waitFor(() =>
      expect(signInSocialMock).toHaveBeenCalledWith({
        provider: 'google',
        callbackURL: '/assessments/new',
      }),
    );

    fireEvent.click(getByRole('button', { name: /github/i }));
    await waitFor(() =>
      expect(signInSocialMock).toHaveBeenCalledWith({
        provider: 'github',
        callbackURL: '/assessments/new',
      }),
    );
  });

  it('validates login form client-side before invoking authClient', async () => {
    const { getByRole, getByLabelText, findByRole } = render(
      <AuthForm mode="login" enabledOAuth={{ google: false, github: false }} />,
    );

    fireEvent.click(getByRole('button', { name: /sign in/i }));
    const alert = await findByRole('alert');
    expect(alert.textContent).toMatch(/valid email/i);
    expect(signInEmailMock).not.toHaveBeenCalled();

    fireEvent.change(getByLabelText(/email/i), { target: { value: 'alex@example.com' } });
    fireEvent.click(getByRole('button', { name: /sign in/i }));
    const pwAlert = await findByRole('alert');
    expect(pwAlert.textContent).toMatch(/password/i);
    expect(signInEmailMock).not.toHaveBeenCalled();
  });

  it('submits email/password login via Better Auth and redirects to / on success', async () => {
    const { getByLabelText, getByRole, queryByLabelText } = render(
      <AuthForm mode="login" enabledOAuth={{ google: false, github: false }} />,
    );

    expect(queryByLabelText(/full name/i)).toBeNull();
    expect(getByRole('link', { name: /sign up/i }).getAttribute('href')).toBe('/signup');

    fireEvent.change(getByLabelText(/email/i), { target: { value: '  alex@example.com  ' } });
    fireEvent.change(getByLabelText(/password/i), { target: { value: 'Secret123!' } });
    fireEvent.click(getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(signInEmailMock).toHaveBeenCalledWith({
        email: 'alex@example.com',
        password: 'Secret123!',
      });
      expect(pushMock).toHaveBeenCalledWith('/');
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it('displays error message on failed login and does not redirect', async () => {
    signInEmailMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'Invalid email or password' },
    });

    const { getByLabelText, getByRole, findByRole } = render(
      <AuthForm mode="login" enabledOAuth={{ google: false, github: false }} />,
    );

    fireEvent.change(getByLabelText(/email/i), { target: { value: 'alex@example.com' } });
    fireEvent.change(getByLabelText(/password/i), { target: { value: 'WrongPass!' } });
    fireEvent.click(getByRole('button', { name: /sign in/i }));

    const alert = await findByRole('alert');
    expect(alert.textContent).toContain('Invalid email or password');
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('renders name field on signup, enforces password length, calls signUp.email, and links to /login', async () => {
    const { getByLabelText, getByRole, findByRole } = render(
      <AuthForm mode="signup" enabledOAuth={{ google: false, github: false }} />,
    );

    expect(getByRole('link', { name: /sign in/i }).getAttribute('href')).toBe('/login');

    fireEvent.change(getByLabelText(/full name/i), { target: { value: 'Alex Morgan' } });
    fireEvent.change(getByLabelText(/email/i), { target: { value: 'alex@example.com' } });
    fireEvent.change(getByLabelText(/password/i), { target: { value: 'short' } });
    fireEvent.click(getByRole('button', { name: /create account/i }));

    const alert = await findByRole('alert');
    expect(alert.textContent).toMatch(/8 characters/i);
    expect(signUpEmailMock).not.toHaveBeenCalled();

    fireEvent.change(getByLabelText(/password/i), { target: { value: 'StrongPass123!' } });
    fireEvent.click(getByRole('button', { name: /create account/i }));

    await waitFor(() => {
      expect(signUpEmailMock).toHaveBeenCalledWith({
        name: 'Alex Morgan',
        email: 'alex@example.com',
        password: 'StrongPass123!',
      });
      expect(pushMock).toHaveBeenCalledWith('/');
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it('supports oauthProviders alias prop, displays OAuth errors, and toggles password visibility', async () => {
    signInSocialMock.mockResolvedValueOnce({
      data: null,
      error: { message: 'OAuth provider unavailable' },
    });

    const { getByLabelText, getByRole, findByRole } = render(
      <AuthForm mode="login" oauthProviders={{ google: true, github: false }} />,
    );

    const passwordInput = getByLabelText(/password/i) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');
    fireEvent.click(getByRole('button', { name: /reveal characters/i }));
    expect(passwordInput.type).toBe('text');
    fireEvent.click(getByRole('button', { name: /hide characters/i }));
    expect(passwordInput.type).toBe('password');

    fireEvent.click(getByRole('button', { name: /google/i }));
    const alert = await findByRole('alert');
    expect(alert.textContent).toContain('OAuth provider unavailable');
  });
});

describe('AppHeader', () => {
  const sampleUser = {
    id: 'user-1',
    name: 'Dr. Jordan Lee',
    email: 'jordan@clinic.io',
  };

  it('renders PostureCheck logo, nav routes with active state, + New Assessment CTA, and user info', () => {
    usePathnameMock.mockReturnValue('/compare');
    const { getByText, getAllByRole, container, rerender } = render(<AppHeader user={sampleUser} />);

    expect(getByText('PostureCheck')).toBeTruthy();
    expect(container.querySelector('svg')).not.toBeNull();
    expect(getByText('Dr. Jordan Lee')).toBeTruthy();
    expect(getByText('jordan@clinic.io')).toBeTruthy();

    const links = getAllByRole('link');
    const dashboardLink = links.find((el) => el.getAttribute('href') === '/' && el.textContent?.includes('Dashboard'));
    const compareLink = links.find((el) => el.getAttribute('href') === '/compare');
    const newAssessmentCta = links.find(
      (el) => el.getAttribute('href') === '/assessments/new' && el.textContent?.includes('+ New Assessment'),
    );

    expect(dashboardLink).toBeTruthy();
    expect(dashboardLink?.getAttribute('aria-current')).toBeNull();
    expect(compareLink).toBeTruthy();
    expect(compareLink?.getAttribute('aria-current')).toBe('page');
    expect(newAssessmentCta).toBeTruthy();

    usePathnameMock.mockReturnValue('/');
    rerender(<AppHeader user={{ id: 'user-2', name: '', email: 'solo@clinic.io' }} />);
    const updatedLinks = getAllByRole('link');
    const activeDashboard = updatedLinks.find(
      (el) => el.getAttribute('href') === '/' && el.textContent?.includes('Dashboard'),
    );
    expect(activeDashboard?.getAttribute('aria-current')).toBe('page');
    expect(getByText('solo@clinic.io')).toBeTruthy();
  });

  it('signs out via authClient.signOut and navigates to /login', async () => {
    const { getByRole } = render(<AppHeader user={sampleUser} />);

    fireEvent.click(getByRole('button', { name: /sign out/i }));

    await waitFor(() => {
      expect(signOutMock).toHaveBeenCalledTimes(1);
      expect(pushMock).toHaveBeenCalledWith('/login');
      expect(refreshMock).toHaveBeenCalled();
    });
  });

  it('toggles responsive mobile menu navigation', () => {
    const { getByRole, queryByTestId } = render(<AppHeader user={sampleUser} />);

    expect(queryByTestId('mobile-nav-menu')).toBeNull();
    const toggleBtn = getByRole('button', { name: /toggle navigation menu/i });
    fireEvent.click(toggleBtn);
    expect(queryByTestId('mobile-nav-menu')).not.toBeNull();

    fireEvent.click(toggleBtn);
    expect(queryByTestId('mobile-nav-menu')).toBeNull();
  });
});

describe('Auth Server Pages (/login & /signup)', () => {
  it('redirects authenticated users away from /login and /signup', async () => {
    getServerSessionMock.mockResolvedValue({
      id: 'u1',
      email: 'alex@example.com',
      name: 'Alex',
    });

    await expect(LoginPage({})).rejects.toThrow('NEXT_REDIRECT:/');
    await expect(SignupPage({})).rejects.toThrow('NEXT_REDIRECT:/');
  });

  it('passes enabled OAuth providers to AuthForm when unauthenticated', async () => {
    getServerSessionMock.mockResolvedValue(null);
    getEnabledOAuthProvidersMock.mockReturnValue({ google: true, github: false });

    const loginTree = await LoginPage({ searchParams: Promise.resolve({ next: '/compare' }) });
    const { queryByRole, getByRole } = render(loginTree);
    expect(getByRole('button', { name: /sign in/i })).toBeTruthy();
    expect(queryByRole('button', { name: /google/i })).not.toBeNull();
    expect(queryByRole('button', { name: /github/i })).toBeNull();
    cleanup();

    const signupTree = await SignupPage({});
    const signupView = render(signupTree);
    expect(signupView.getByRole('button', { name: /create account/i })).toBeTruthy();
    expect(signupView.queryByRole('button', { name: /google/i })).not.toBeNull();
    expect(signupView.queryByRole('button', { name: /github/i })).toBeNull();
    expect(signupView.getByRole('button', { name: 'EN' })).toBeTruthy();
    expect(signupView.getByRole('button', { name: 'עב' })).toBeTruthy();
  });

  it('renders AuthForm and AppHeader in Hebrew when wrapped in I18nProvider initialLocale="he"', async () => {
    const { getByRole, getByText, getAllByRole, findByRole, unmount } = render(
      <I18nProvider initialLocale="he">
        <AppHeader
          user={{ id: 'u1', name: 'Dr. Jordan Lee', email: 'jordan@clinic.io' }}
        />
        <AuthForm mode="login" enabledOAuth={{ google: true, github: false }} />
      </I18nProvider>,
    );

    expect(getByText('מערכת ניתוח יציבה')).toBeTruthy();
    expect(getByText('לוח בקרה')).toBeTruthy();
    expect(getByText('+ בדיקה חדשה')).toBeTruthy();
    expect(getByRole('button', { name: 'התנתקות' })).toBeTruthy();
    expect(getByText('ברוכים השבים')).toBeTruthy();
    expect(getByRole('button', { name: 'המשך עם Google' })).toBeTruthy();

    fireEvent.click(getByRole('button', { name: 'התחברות' }));
    const alert = await findByRole('alert');
    expect(alert.textContent).toContain('נא להזין כתובת אימייל תקינה.');

    // Switching language via LanguageSwitcher updates labels back to English
    const enButtons = getAllByRole('button', { name: 'EN' });
    fireEvent.click(enButtons[0]);
    expect(getByText('Welcome back')).toBeTruthy();
    expect(getByText('Dashboard')).toBeTruthy();
    unmount();
  });
});
