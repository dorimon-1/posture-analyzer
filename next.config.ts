import type { NextConfig } from 'next';
import {
  getSecurityHeaders as buildSecurityHeaders,
  type CspOptions,
  type SecurityHeader,
} from './src/lib/security/csp';

export type { CspOptions, SecurityHeader };

export function getSecurityHeaders(opts?: CspOptions): SecurityHeader[] {
  return buildSecurityHeaders(opts);
}

const nextConfig: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite'],
  outputFileTracingExcludes: {
    '*': ['./public/mediapipe/**'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: getSecurityHeaders(),
      },
      {
        source: '/oauth/consent',
        headers: [
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
          {
            key: 'Cache-Control',
            value: 'no-store',
          },
        ],
      },
      {
        source: '/settings/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store',
          },
        ],
      },
      {
        source: '/mediapipe/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
