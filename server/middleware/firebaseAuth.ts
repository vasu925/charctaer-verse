import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      authUid?: string;
    }
  }
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedProjectId: string | null = null;
let jwksCache: { keys: Map<string, crypto.KeyObject>; expiresAt: number } = {
  keys: new Map(),
  expiresAt: 0,
};
let inFlightJwks: Promise<Map<string, crypto.KeyObject>> | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId !== null) return cachedProjectId;

  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (envId) {
    cachedProjectId = envId;
    return cachedProjectId;
  }

  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    cachedProjectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    cachedProjectId = '';
  }
  return cachedProjectId;
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  const seconds = match ? Number(match[1]) : 3600;
  return Math.max(300, Math.min(86_400, Number.isFinite(seconds) ? seconds : 3600));
}

async function fetchGoogleJwks(forceRefresh = false): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!forceRefresh && jwksCache.keys.size > 0 && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }

  if (inFlightJwks) {
    return inFlightJwks;
  }

  inFlightJwks = (async () => {
    try {
      const response = await fetch(GOOGLE_JWKS_URL, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        throw new Error(`JWKS HTTP ${response.status}`);
      }
      const data = (await response.json()) as { keys?: JwkKey[] };
      const map = new Map<string, crypto.KeyObject>();
      for (const jwk of data.keys || []) {
        if (jwk.kid && jwk.kty === 'RSA' && jwk.n && jwk.e) {
          const publicKey = crypto.createPublicKey({
            key: { kty: 'RSA', n: jwk.n, e: jwk.e },
            format: 'jwk',
          });
          map.set(jwk.kid, publicKey);
        }
      }
      const ttlMs = parseMaxAgeSeconds(response.headers.get('cache-control')) * 1000;
      if (map.size > 0) {
        jwksCache = { keys: map, expiresAt: Date.now() + ttlMs };
      }
      return map;
    } finally {
      inFlightJwks = null;
    }
  })();

  return inFlightJwks;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const raw = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function verifyFirebaseIdToken(token: string): Promise<string | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerSeg, payloadSeg, sigSeg] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerSeg);
  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
  }>(payloadSeg);
  if (!payload) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 30) return null;

  let keys = await fetchGoogleJwks(false).catch(() => new Map<string, crypto.KeyObject>());
  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    keys = await fetchGoogleJwks(true).catch(() => new Map<string, crypto.KeyObject>());
    publicKey = keys.get(header.kid);
  }
  if (!publicKey) return null;

  try {
    const signature = Buffer.from(sigSeg, 'base64url');
    const signedData = Buffer.from(`${headerSeg}.${payloadSeg}`, 'utf8');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signedData);
    verifier.end();
    const valid = verifier.verify(publicKey, signature);
    return valid ? payload.sub : null;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Attaches verified `req.authUid` when a valid Firebase ID token is supplied.
 * Allows anonymous guests through so guest browsing/chat continues working smoothly.
 */
export async function optionalFirebaseAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const uid = await verifyFirebaseIdToken(token);
    if (uid) {
      req.authUid = uid;
    }
  } catch {
    // Invalid token treated as unauthenticated guest
  }
  next();
}

/**
 * Requires a valid, cryptographically verified Firebase ID token.
 * Blocks unauthenticated bots from uploading media or invoking costly generation endpoints.
 */
export async function requireFirebaseAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  try {
    const uid = await verifyFirebaseIdToken(token);
    if (!uid) {
      res.status(401).json({ error: 'Your session expired. Please sign in again.' });
      return;
    }
    req.authUid = uid;
    next();
  } catch {
    res.status(401).json({ error: 'Could not verify your sign-in session. Please sign in again.' });
  }
}
