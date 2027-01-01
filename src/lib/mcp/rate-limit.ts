export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check: (key: string, now?: number) => RateLimitResult;
  reset: () => void;
}

export function createSlidingWindowRateLimiter(opts?: {
  maxRequests?: number;
  windowMs?: number;
}): SlidingWindowRateLimiter {
  const maxRequests = opts?.maxRequests ?? 60;
  const windowMs = opts?.windowMs ?? 60_000;
  const buckets = new Map<string, number[]>();

  function check(key: string, now = Date.now()): RateLimitResult {
    const cutoff = now - windowMs;
    const existing = buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1_000, oldest + windowMs - now);
      buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
      };
    }

    active.push(now);
    buckets.set(key, active);

    // Prevent unbounded growth across long-lived processes
    if (buckets.size > 1_000) {
      for (const [bucketKey, timestamps] of buckets.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          buckets.delete(bucketKey);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  function reset(): void {
    buckets.clear();
  }

  return { check, reset };
}
