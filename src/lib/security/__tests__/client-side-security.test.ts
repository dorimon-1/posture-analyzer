import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import nextConfig from '../../../../next.config';
import { proxy } from '@/proxy';
import {
  buildContentSecurityPolicy,
  generateCspNonce,
  getSecurityHeaders,
} from '@/lib/security/csp';
import {
  isSafeClientRedirectUrl,
  safeWindowAssign,
} from '@/lib/security/safe-redirect';

describe('Client-side security: CSP nonces, headers, preview toolbar, and safe redirects', () => {
  const savedVercelEnv = process.env.VERCEL_ENV;

  afterEach(() => {
    if (savedVercelEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = savedVercelEnv;
    }
    vi.restoreAllMocks();
  });

  it('builds a strict production CSP with per-request nonce, frame-src none, and no unsafe-inline in script-src', () => {
    const nonce = generateCspNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(generateCspNonce()).not.toBe(nonce);

    const csp = buildContentSecurityPolicy({ nonce, isPreview: false, isDev: false });
    const scriptSrc = csp
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src '))!;

    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).toContain("'strict-dynamic'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(scriptSrc).not.toContain('vercel.live');

    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain('vercel.live');
  });

  it('allows Vercel Toolbar directives only when isPreview is true', () => {
    const nonce = generateCspNonce();
    const previewCsp = buildContentSecurityPolicy({ nonce, isPreview: true, isDev: false });
    const scriptSrc = previewCsp
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src '))!;

    expect(scriptSrc).toContain('https://vercel.live');
    expect(scriptSrc).toContain(`'nonce-${nonce}'`);
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(previewCsp).toContain('wss://ws-us3.pusher.com');
    expect(previewCsp).toContain('https://assets.vercel.com');
    expect(previewCsp).toContain('frame-src https://vercel.live');
  });

  it('includes Permissions-Policy and hardened OAuth/Settings route headers in next.config.ts', async () => {
    const headers = getSecurityHeaders();
    expect(headers).toContainEqual({
      key: 'Permissions-Policy',
      value: 'camera=(self), microphone=(), geolocation=()',
    });
    expect(headers).toContainEqual({
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    });

    const routeHeaders = await nextConfig.headers!();
    const consentRule = routeHeaders.find((r) => r.source === '/oauth/consent');
    expect(consentRule?.headers).toContainEqual({
      key: 'Referrer-Policy',
      value: 'no-referrer',
    });
    expect(consentRule?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'no-store',
    });

    const settingsRule = routeHeaders.find((r) => r.source === '/settings/:path*');
    expect(settingsRule?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'no-store',
    });
  });

  it('attaches unique per-request CSP nonces in proxy.ts, protects private routes, and leaves public auth pages accessible', () => {
    // Public auth / consent routes pass through with unique CSP nonces
    const loginRes1 = proxy(new NextRequest('http://localhost:3000/login'));
    const loginRes2 = proxy(new NextRequest('http://localhost:3000/login'));
    expect(loginRes1.status).toBe(200);
    expect(loginRes2.status).toBe(200);

    const csp1 = loginRes1.headers.get('content-security-policy') || '';
    const csp2 = loginRes2.headers.get('content-security-policy') || '';
    const nonce1 = csp1.match(/'nonce-([^']+)'/)?.[1];
    const nonce2 = csp2.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce1).toBeTruthy();
    expect(nonce2).toBeTruthy();
    expect(nonce1).not.toBe(nonce2);
    expect(csp1).not.toContain("script-src 'self' 'unsafe-inline'");

    // /oauth/consent gets no-referrer + no-store
    const consentRes = proxy(new NextRequest('http://localhost:3000/oauth/consent?client_id=c1'));
    expect(consentRes.status).toBe(200);
    expect(consentRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(consentRes.headers.get('cache-control')).toBe('no-store');

    // /settings redirects unauthenticated users and sets no-store for authenticated users
    const unauthSettings = proxy(new NextRequest('http://localhost:3000/settings'));
    expect(unauthSettings.status).toBe(307);
    expect(unauthSettings.headers.get('location')).toBe(
      'http://localhost:3000/login?next=%2Fsettings',
    );

    const authedSettings = proxy(
      new NextRequest('http://localhost:3000/settings', {
        headers: { cookie: 'better-auth.session_token=valid-cookie' },
      }),
    );
    expect(authedSettings.status).toBe(200);
    expect(authedSettings.headers.get('cache-control')).toBe('no-store');
  });

  it('allows safe redirect URLs and blocks javascript:, data:, vbscript:, file:, blob:, and protocol-relative URLs', () => {
    expect(isSafeClientRedirectUrl('/oauth/consent?sig=abc')).toBe(true);
    expect(isSafeClientRedirectUrl('https://muse.example.com/callback?code=123')).toBe(true);
    expect(isSafeClientRedirectUrl('http://127.0.0.1:45678/callback')).toBe(true);
    expect(isSafeClientRedirectUrl('cursor://mcp/callback?code=abc')).toBe(true);

    expect(isSafeClientRedirectUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeClientRedirectUrl('  JaVaScRiPt:alert(1)')).toBe(false);
    expect(isSafeClientRedirectUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeClientRedirectUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeClientRedirectUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeClientRedirectUrl('blob:https://example.com/uuid')).toBe(false);
    expect(isSafeClientRedirectUrl('//evil.example.com/phish')).toBe(false);
    expect(isSafeClientRedirectUrl('')).toBe(false);

    const assignMock = vi.fn();
    expect(safeWindowAssign('javascript:alert(1)', assignMock)).toBe(false);
    expect(assignMock).not.toHaveBeenCalled();

    expect(safeWindowAssign('https://muse.example.com/cb?code=1', assignMock)).toBe(true);
    expect(assignMock).toHaveBeenCalledWith('https://muse.example.com/cb?code=1');
  });
});
