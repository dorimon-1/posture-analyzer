import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyMediaPipeWasm } from '../copy-mediapipe-wasm.mjs';
import nextConfig, { getSecurityHeaders } from '../../next.config';

describe('scaffold config & MediaPipe WASM copy script', () => {
  it('copies only vision_wasm_* files and excludes mask_tracker_wasm_module_internal.wasm', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-wasm-'));
    const src = path.join(tmp, 'src');
    const dest = path.join(tmp, 'dest');
    fs.mkdirSync(src);
    for (const f of [
      'vision_wasm_internal.wasm',
      'vision_wasm_internal.js',
      'vision_wasm_nosimd_internal.wasm',
      'vision_wasm_nosimd_internal.js',
      'mask_tracker_wasm_module_internal.wasm',
    ]) {
      fs.writeFileSync(path.join(src, f), 'stub');
    }

    const copied = copyMediaPipeWasm(src, dest);
    expect(copied.sort()).toEqual([
      'vision_wasm_internal.js',
      'vision_wasm_internal.wasm',
      'vision_wasm_nosimd_internal.js',
      'vision_wasm_nosimd_internal.wasm',
    ]);
    expect(fs.existsSync(path.join(dest, 'mask_tracker_wasm_module_internal.wasm'))).toBe(false);
  });

  it('configures outputFileTracingExcludes, /(.*) security headers, immutable WASM caching, and hardened CSP without COEP', async () => {
    expect(nextConfig.outputFileTracingExcludes?.['*']).toContain('./public/mediapipe/**');
    const headers = getSecurityHeaders();
    const csp = headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    const scriptSrc = csp
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src ')) ?? '';
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain('https://vercel.com');
    expect(csp).toContain('https://*.private.blob.vercel-storage.com');
    expect(csp).toContain('https://*.hf.co');
    expect(csp).toContain("media-src 'self' blob:");
    expect(headers).toContainEqual({
      key: 'Permissions-Policy',
      value: 'camera=(self), microphone=(), geolocation=()',
    });
    expect(headers.some((h) => h.key === 'Cross-Origin-Embedder-Policy')).toBe(false);
    const routeHeaders = await nextConfig.headers!();
    const globalRule = routeHeaders.find((r) => r.source === '/(.*)');
    expect(globalRule?.headers.some((h) => h.key === 'Content-Security-Policy')).toBe(true);
    const wasmRule = routeHeaders.find((r) => r.source === '/mediapipe/:path*');
    expect(wasmRule?.headers).toContainEqual({
      key: 'Cache-Control',
      value: 'public, max-age=31536000, immutable',
    });
  });
});
