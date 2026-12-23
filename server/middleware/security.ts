import { NextFunction, Request, Response } from 'express';

const SAFE_IP_PATTERN = /^[0-9a-fA-F:.]{2,64}$/;
const MAX_TRACKED_KEYS = 20_000;

/**
 * Resolves the real client IP cleanly behind Cloudflare or reverse proxies.
 * Express `trust proxy` handles X-Forwarded-For; CF-Connecting-IP is used when present.
 */
export function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string') {
    const trimmed = cfIp.trim();
    if (SAFE_IP_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  const expressIp = req.ip || req.socket.remoteAddress || 'unknown';
  return expressIp.slice(0, 64);
}

/**
 * Defensive HTTP headers compatible with Cloudflare proxy and iframe previews.
 * Intentionally omits X-Frame-Options / restrictive frame-ancestors so embedded previews work.
 */
export function securityHeaders(isProd: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), interest-cohort=()'
    );

    if (isProd) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://huggingface.co https://*.huggingface.co https://hf.co https://*.hf.co; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; form-action 'self'"
      );
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    if (req.path.startsWith('/api/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (!req.path.startsWith('/api/portraits/')) {
        res.setHeader('Cache-Control', 'no-store');
      }
    }

    next();
  };
}

/**
 * Verifies same-origin for browser state-changing API requests when an Origin header is sent.
 */
export function originGuard(allowedHost?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }

    const origin = req.headers.origin;
    if (!origin || typeof origin !== 'string') {
      next();
      return;
    }

    try {
      const originHost = new URL(origin).host.toLowerCase();
      const rawForwardedHost = req.headers['x-forwarded-host'];
      const forwardedHost =
        typeof rawForwardedHost === 'string'
          ? rawForwardedHost.split(',')[0].trim().toLowerCase()
          : '';
      const requestHost = (req.headers.host || '').toLowerCase();

      if (
        originHost === requestHost ||
        (forwardedHost && originHost === forwardedHost) ||
        (allowedHost && originHost === allowedHost.toLowerCase())
      ) {
        next();
        return;
      }

      res.status(403).json({ error: 'Cross-origin request blocked.' });
    } catch {
      res.status(403).json({ error: 'Invalid request origin.' });
    }
  };
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  keyPrefix: string;
  windowMs: number;
  max: number;
  guestMax?: number;
  message?: string;
}

function getCallerKey(req: Request): string {
  if (req.authUid) return `uid:${req.authUid}`;
  return `ip:${getClientIp(req)}`;
}

/**
 * Bounded-memory fixed-window rate limiter safe for high concurrent traffic.
 * Verified signed-in users are keyed by UID so shared Wi-Fi networks don't throttle each other.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, RateBucket>();

  const sweepTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, bucket] of buckets) {
      if (bucket.resetAt <= now) {
        buckets.delete(k);
      }
    }
  }, Math.max(30_000, options.windowMs));
  sweepTimer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const callerKey = getCallerKey(req);
    const key = `${options.keyPrefix}:${callerKey}`;
    const limit = !req.authUid && typeof options.guestMax === 'number' ? options.guestMax : options.max;
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= MAX_TRACKED_KEYS && !buckets.has(key)) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, limit - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSec));

    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: options.message || 'Too many requests right now. Please pause a moment and try again.',
      });
      return;
    }

    next();
  };
}

export interface ConcurrencyGuardOptions {
  maxGlobal: number;
  maxPerIp: number;
}

/**
 * Limits simultaneous expensive in-flight requests globally and per caller so bursts
 * from many concurrent users degrade smoothly instead of exhausting server resources.
 */
export function createConcurrencyGuard(options: ConcurrencyGuardOptions) {
  let activeGlobal = 0;
  const activeByCaller = new Map<string, number>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const callerKey = getCallerKey(req);
    const activeCaller = activeByCaller.get(callerKey) || 0;

    if (activeGlobal >= options.maxGlobal) {
      res.setHeader('Retry-After', '2');
      res.status(503).json({
        error: 'Server is busy handling many requests right now. Please try again in a moment.',
      });
      return;
    }

    if (activeCaller >= options.maxPerIp) {
      res.setHeader('Retry-After', '2');
      res.status(429).json({
        error: 'Too many simultaneous requests from your connection. Wait for one to finish first.',
      });
      return;
    }

    activeGlobal += 1;
    activeByCaller.set(callerKey, activeCaller + 1);

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeGlobal = Math.max(0, activeGlobal - 1);
      const current = (activeByCaller.get(callerKey) || 1) - 1;
      if (current <= 0) {
        activeByCaller.delete(callerKey);
      } else {
        activeByCaller.set(callerKey, current);
      }
    };

    res.on('finish', release);
    res.on('close', release);
    next();
  };
}
