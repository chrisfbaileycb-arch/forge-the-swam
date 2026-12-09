import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export type ServerProviderId = 'openrouter' | 'groq' | 'cohere' | 'custom';

export interface ProviderEnvConfig {
  appOrigin?: string;
  customApiOrigins?: string;
  ollamaBridgeUrl?: string;
  openrouterApiKey?: string;
  groqApiKey?: string;
  cohereApiKey?: string;
  customApiKey?: string;
  serverCreditAccessToken?: string;
}

export function timingSafeTokenEqual(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Checks whether an IPv4 address belongs to private, loopback, link-local,
 * carrier-grade NAT, multicast, or otherwise non-public ranges.
 */
export function isRestrictedIpv4(ip: string): boolean {
  if (net.isIP(ip) !== 4) return true;
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function parseApprovedOrigins(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const u = new URL(trimmed);
      if (u.protocol === 'https:') {
        set.add(u.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return set;
}

export interface CustomUrlValidationResult {
  allowed: boolean;
  normalizedBaseUrl?: string;
  isOllamaBridge?: boolean;
  error?: string;
}

export async function validateCustomBaseUrl(
  rawBaseUrl: string | undefined,
  env: ProviderEnvConfig,
  lookupFn: (hostname: string) => Promise<Array<{ address: string; family: number }>> = (host) =>
    dns.lookup(host, { all: true })
): Promise<CustomUrlValidationResult> {
  if (!rawBaseUrl || !rawBaseUrl.trim()) {
    return { allowed: false, error: 'Custom provider requires a base URL (for example, https://inference.example/v1).' };
  }

  const normalized = normalizeBaseUrl(rawBaseUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { allowed: false, error: 'Custom base URL is not a valid URL.' };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, error: 'Custom base URL must not contain embedded credentials.' };
  }

  // Exact administrator-configured Ollama bridge exception
  const configuredBridge = env.ollamaBridgeUrl ? normalizeBaseUrl(env.ollamaBridgeUrl) : null;
  if (configuredBridge && normalized === configuredBridge) {
    return { allowed: true, normalizedBaseUrl: normalized, isOllamaBridge: true };
  }

  if (parsed.protocol !== 'https:') {
    return {
      allowed: false,
      error:
        'Custom API endpoints must use HTTPS and be explicitly approved in CUSTOM_API_ORIGINS. Localhost/Ollama bridges require server OLLAMA_BRIDGE_URL configuration.',
    };
  }

  const approved = parseApprovedOrigins(env.customApiOrigins);
  if (!approved.has(parsed.origin)) {
    return {
      allowed: false,
      error: `Custom API origin "${parsed.origin}" is not in the server's approved CUSTOM_API_ORIGINS allowlist.`,
    };
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) !== 0) {
    if (isRestrictedIpv4(host)) {
      return { allowed: false, error: 'Custom API destination IP address is restricted.' };
    }
    return { allowed: true, normalizedBaseUrl: normalized, isOllamaBridge: false };
  }

  try {
    const records = await lookupFn(host);
    if (!records || records.length === 0) {
      return { allowed: false, error: 'Custom API hostname could not be resolved.' };
    }
    for (const rec of records) {
      // Conservatively reject IPv6 and any private/reserved IPv4
      if (rec.family !== 4 || isRestrictedIpv4(rec.address)) {
        return {
          allowed: false,
          error: 'Custom API hostname resolved to a private, reserved, or non-IPv4 address.',
        };
      }
    }
  } catch {
    return { allowed: false, error: 'DNS verification failed for the custom API hostname.' };
  }

  return { allowed: true, normalizedBaseUrl: normalized, isOllamaBridge: false };
}

export function validatePushEndpointUrl(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host) !== 0 && isRestrictedIpv4(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
]);

/**
 * Returns a copy of an HTTP headers map with sensitive authentication headers stripped.
 */
export function stripSensitiveHeaders(
  headers: Record<string, string | string[] | undefined>
): Record<string, string | string[] | undefined> {
  const safe: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_HEADER_NAMES.has(key.toLowerCase())) {
      safe[key] = value;
    }
  }
  return safe;
}

/**
 * Strips bearer tokens, provider API keys, and sensitive credential fields from log strings.
 */
export function redactSecretsForLog(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(
      /(authorization|x-api-key|apiKey|api_key|serverAccessToken|server_access_token|vapidPrivateKey|VAPID_PRIVATE_KEY|p256dh|cookie)(["']?\s*[:=]\s*["']?)([^\s"',;}\]]+)/gi,
      '$1$2[REDACTED]'
    )
    .replace(/\b(sk-or-v1-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_KEY]');
}

export function resolveApiKey(
  provider: ServerProviderId,
  userKey: string | undefined,
  serverAccessToken: string | undefined,
  env: ProviderEnvConfig
): { apiKey: string | null; source: 'user' | 'server' | 'none' } {
  const trimmedUser = userKey?.trim();
  if (trimmedUser) {
    return { apiKey: trimmedUser, source: 'user' };
  }

  if (timingSafeTokenEqual(serverAccessToken?.trim(), env.serverCreditAccessToken?.trim())) {
    const serverKeys: Record<ServerProviderId, string | undefined> = {
      openrouter: env.openrouterApiKey,
      groq: env.groqApiKey,
      cohere: env.cohereApiKey,
      custom: env.customApiKey,
    };
    const key = serverKeys[provider]?.trim();
    if (key) {
      return { apiKey: key, source: 'server' };
    }
  }

  return { apiKey: null, source: 'none' };
}

export function normalizeModelForProvider(provider: ServerProviderId, model: string): string {
  const trimmed = model.trim();
  if (provider === 'groq' && trimmed.toLowerCase().startsWith('groq/')) {
    return trimmed.slice(5);
  }
  return trimmed;
}

export function buildUpstreamChatSpec(
  provider: ServerProviderId,
  model: string,
  apiKey: string | null,
  customBaseUrl: string | undefined,
  env: ProviderEnvConfig
): { url: string; headers: Record<string, string>; normalizedModel: string } {
  const normalizedModel = normalizeModelForProvider(provider, model);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };

  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  switch (provider) {
    case 'openrouter': {
      headers['HTTP-Referer'] = env.appOrigin?.trim() || 'https://forgetheswarm.app';
      headers['X-Title'] = 'Forge the Swarm';
      return {
        url: 'https://openrouter.ai/api/v1/chat/completions',
        headers,
        normalizedModel,
      };
    }
    case 'groq':
      return {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        headers,
        normalizedModel,
      };
    case 'cohere':
      return {
        url: 'https://api.cohere.com/v2/chat',
        headers,
        normalizedModel,
      };
    case 'custom': {
      const base = normalizeBaseUrl(customBaseUrl || '');
      return {
        url: `${base}/chat/completions`,
        headers,
        normalizedModel,
      };
    }
  }
}

export function sanitizeUpstreamError(status: number, provider: ServerProviderId): string {
  if (status === 401 || status === 403) {
    return `Authentication failed with ${provider} (${status}). Check your API key or server access token.`;
  }
  if (status === 404) {
    return `Selected model or endpoint was not found on ${provider} (404). Verify the model ID.`;
  }
  if (status === 429) {
    return `Rate limit exceeded on ${provider} (429). Wait briefly or switch providers.`;
  }
  if (status >= 500) {
    return `Upstream ${provider} service returned a temporary server error (${status}).`;
  }
  return `Provider ${provider} rejected the request (${status}). Check model ID and request settings.`;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = 60, windowMs = 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): { allowed: boolean; remaining: number } {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { allowed: false, remaining: 0 };
    }
    recent.push(now);
    this.hits.set(key, recent);
    return { allowed: true, remaining: Math.max(0, this.limit - recent.length) };
  }
}
