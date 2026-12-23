import path from 'path';

export interface CustomAiNode {
  id: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export const PORT = Number(process.env.PORT) || 3000;
export const IS_PROD = process.env.NODE_ENV === 'production';
// Vercel functions have a writable temporary directory, not a persistent project filesystem.
export const PORTRAITS_DIR = process.env.VERCEL === '1'
  ? path.resolve('/tmp', 'character-verse', 'portraits')
  : path.resolve(process.cwd(), 'data', 'portraits');

export const MAX_CHAT_TURNS = 24;
export const MAX_TEXT_LENGTH = 4000;
export const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

export function getModel1Keys(): string[] {
  const raw = process.env.GEMINI_API_KEYS || process.env.MODEL1_API_KEYS || process.env.GEMINI_API_KEY || '';
  return raw
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean);
}

export function getModel1Key(): string {
  return getModel1Keys()[0] || '';
}

export function getModel2Key(): string {
  return (process.env.GROQ_API_KEY || process.env.GROK_API_KEY || process.env.XAI_API_KEY || '').trim();
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  return false;
}

export function getAllowedAppHost(): string | undefined {
  const raw = (process.env.APP_URL || '').trim();
  if (!raw || raw === 'MY_APP_URL') return undefined;
  try {
    return new URL(raw).host;
  } catch {
    return undefined;
  }
}

function normalizeNodeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const allowPrivate = process.env.ALLOW_PRIVATE_AI_NODES === 'true';
    if (!allowPrivate && isBlockedPrivateHost(parsed.hostname)) {
      return null;
    }
    const clean = parsed.toString().replace(/\/+$/, '');
    return clean;
  } catch {
    return null;
  }
}

/**
 * Loads one or more self-hosted OpenAI-compatible AI server nodes
 * (e.g. Ollama, vLLM, llama.cpp, LM Studio) from server env vars.
 * Comma-separated URLs in CUSTOM_AI_BASE_URLS enable round-robin load
 * balancing and automatic failover across multiple AI servers.
 */
export function getCustomAiNodes(): CustomAiNode[] {
  const rawUrls = (process.env.CUSTOM_AI_BASE_URLS || process.env.CUSTOM_AI_BASE_URL || '').trim();
  if (!rawUrls) return [];

  const model = (process.env.CUSTOM_AI_MODEL || 'llama3.1').trim();
  const apiKey = (process.env.CUSTOM_AI_API_KEY || '').trim();

  return rawUrls
    .split(',')
    .map((u) => normalizeNodeUrl(u))
    .filter((u): u is string => Boolean(u))
    .map((baseUrl, index) => ({
      id: `node_${index + 1}`,
      baseUrl,
      model,
      apiKey,
    }));
}
