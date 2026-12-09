import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as webpush from 'web-push';
import {
  buildUpstreamChatSpec,
  normalizeBaseUrl,
  redactSecretsForLog,
  resolveApiKey,
  sanitizeUpstreamError,
  SlidingWindowRateLimiter,
  validateCustomBaseUrl,
  validatePushEndpointUrl,
  type ProviderEnvConfig,
  type ServerProviderId,
} from './server/proxy-security.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const IS_PROD = process.env.NODE_ENV === 'production';

function getProviderEnv(): ProviderEnvConfig {
  return {
    appOrigin: process.env.APP_ORIGIN || process.env.APP_URL,
    customApiOrigins: process.env.CUSTOM_API_ORIGINS,
    ollamaBridgeUrl: process.env.OLLAMA_BRIDGE_URL,
    openrouterApiKey: process.env.OPENROUTER_API_KEY,
    groqApiKey: process.env.GROQ_API_KEY,
    cohereApiKey: process.env.COHERE_API_KEY,
    customApiKey: process.env.CUSTOM_API_KEY,
    serverCreditAccessToken: process.env.SERVER_CREDIT_ACCESS_TOKEN,
  };
}

// Configure Web Push VAPID keys (from env or ephemeral in-memory pair for preview/local testing)
let vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
let vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
const vapidSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:ops@forgetheswarm.local';

if (!vapidPublicKey || !vapidPrivateKey) {
  const generated = webpush.generateVAPIDKeys();
  vapidPublicKey = generated.publicKey;
  vapidPrivateKey = generated.privateKey;
}

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

interface StoredSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

// Ephemeral in-memory subscription store keyed by endpoint
const pushSubscriptions = new Map<string, StoredSubscription>();

const rateLimiter = new SlidingWindowRateLimiter(60, 60_000);

function getClientIp(req: express.Request): string {
  return req.socket.remoteAddress || req.ip || 'unknown';
}

function isSameOriginAllowed(req: express.Request): boolean {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    if (typeof host === 'string' && parsedOrigin.host === host) {
      return true;
    }
    const configured = process.env.APP_ORIGIN || process.env.APP_URL;
    if (configured) {
      const parsedConfigured = new URL(configured);
      if (parsedOrigin.origin === parsedConfigured.origin) return true;
    }
    if (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1') {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const VALID_PROVIDERS = new Set<ServerProviderId>(['openrouter', 'groq', 'cohere', 'custom']);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Security headers for production static serving and API routes
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (IS_PROD) {
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
      );
    }
    next();
  });

  // Strict 256 KB body limit on API routes
  app.use('/api', express.json({ limit: '256kb' }));

  // Rate limit + Origin validation for POST /api/*
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST') {
      if (!isSameOriginAllowed(req)) {
        res.status(403).json({ error: 'Cross-origin request rejected.' });
        return;
      }
      const { allowed } = rateLimiter.check(getClientIp(req));
      if (!allowed) {
        res.status(429).json({ error: 'Rate limit exceeded (60 requests/minute). Please wait and retry.' });
        return;
      }
    }
    next();
  });

  // GET /api/health — lightweight liveness probe for Render / Google Cloud Run
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', app: 'Forge the Swarm' });
  });

  // GET /api/providers — returns bridge & push capability flags without exposing secrets
  app.get('/api/providers', (_req, res) => {
    const env = getProviderEnv();
    res.json({
      ollamaBridgeConfigured: Boolean(env.ollamaBridgeUrl?.trim()),
      ollamaBridgeUrl: env.ollamaBridgeUrl?.trim() ? normalizeBaseUrl(env.ollamaBridgeUrl) : null,
      pushConfigured: Boolean(vapidPublicKey),
      vapidPublicKey,
    });
  });

  // GET /api/push/vapid-public-key
  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: vapidPublicKey });
  });

  // POST /api/push/subscribe
  app.post('/api/push/subscribe', (req, res) => {
    const body = req.body as Partial<StoredSubscription> | null;
    if (
      !body ||
      typeof body.endpoint !== 'string' ||
      !validatePushEndpointUrl(body.endpoint) ||
      !body.keys ||
      typeof body.keys.p256dh !== 'string' ||
      typeof body.keys.auth !== 'string'
    ) {
      res.status(400).json({ error: 'Invalid Web Push subscription payload.' });
      return;
    }

    pushSubscriptions.set(body.endpoint, {
      endpoint: body.endpoint,
      keys: {
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
      },
    });

    res.status(201).json({ subscribed: true, activeSubscriptions: pushSubscriptions.size });
  });

  // POST /api/push/unsubscribe
  app.post('/api/push/unsubscribe', (req, res) => {
    const body = req.body as { endpoint?: string } | null;
    if (body?.endpoint && typeof body.endpoint === 'string') {
      pushSubscriptions.delete(body.endpoint);
    }
    res.json({ subscribed: false, activeSubscriptions: pushSubscriptions.size });
  });

  // POST /api/push/notify — dispatches Web Push alert to matching or active subscriptions
  app.post('/api/push/notify', async (req, res) => {
    const body = req.body as {
      endpoint?: string;
      title?: string;
      body?: string;
      tag?: string;
      runId?: string;
    } | null;

    const payload = JSON.stringify({
      title: typeof body?.title === 'string' ? body.title.slice(0, 120) : 'Forge the Swarm',
      body: typeof body?.body === 'string' ? body.body.slice(0, 320) : 'Your swarm workflow completed.',
      tag: typeof body?.tag === 'string' ? body.tag.slice(0, 64) : 'forge-swarm-alert',
      runId: typeof body?.runId === 'string' ? body.runId.slice(0, 80) : undefined,
      url: '/',
    });

    const targets: StoredSubscription[] = [];
    if (body?.endpoint && pushSubscriptions.has(body.endpoint)) {
      targets.push(pushSubscriptions.get(body.endpoint)!);
    } else {
      for (const sub of pushSubscriptions.values()) {
        targets.push(sub);
      }
    }

    if (targets.length === 0) {
      res.json({ delivered: 0, fallbackLocal: true });
      return;
    }

    let delivered = 0;
    await Promise.all(
      targets.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, payload, { TTL: 60 });
          delivered += 1;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            pushSubscriptions.delete(sub.endpoint);
          }
        }
      })
    );

    res.json({ delivered, fallbackLocal: delivered === 0 });
  });

  // POST /api/models — lists available models from OpenRouter, Groq, Cohere, or approved Custom endpoint
  app.post('/api/models', async (req, res) => {
    const body = req.body as {
      provider?: string;
      apiKey?: string;
      baseUrl?: string;
      serverAccessToken?: string;
    } | null;

    if (!body || !body.provider || !VALID_PROVIDERS.has(body.provider as ServerProviderId)) {
      res.status(400).json({ error: 'Unsupported provider.' });
      return;
    }

    const provider = body.provider as ServerProviderId;
    const env = getProviderEnv();
    const { apiKey } = resolveApiKey(provider, body.apiKey, body.serverAccessToken, env);

    let url = '';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    if (provider === 'openrouter') {
      url = 'https://openrouter.ai/api/v1/models';
      headers['HTTP-Referer'] = env.appOrigin || 'https://forgetheswarm.app';
      headers['X-Title'] = 'Forge the Swarm';
    } else if (provider === 'groq') {
      if (!apiKey) {
        res.status(401).json({ error: 'Groq model listing requires a Groq API key.' });
        return;
      }
      url = 'https://api.groq.com/openai/v1/models';
    } else if (provider === 'cohere') {
      if (!apiKey) {
        res.status(401).json({ error: 'Cohere model listing requires a Cohere API key.' });
        return;
      }
      url = 'https://api.cohere.com/v1/models';
    } else if (provider === 'custom') {
      const check = await validateCustomBaseUrl(body.baseUrl, env);
      if (!check.allowed || !check.normalizedBaseUrl) {
        res.status(403).json({ error: check.error || 'Custom endpoint is not approved.' });
        return;
      }
      url = `${check.normalizedBaseUrl}/models`;
    }

    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 15_000);

    try {
      const upstream = await fetch(url, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: abortController.signal,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: sanitizeUpstreamError(upstream.status, provider) });
        return;
      }

      const raw = (await upstream.json()) as {
        data?: Array<{ id: string; name?: string }>;
        models?: Array<{ name: string; id?: string }>;
      };

      let items: Array<{ id: string; name?: string }> = [];
      if (provider === 'cohere' && Array.isArray(raw.models)) {
        items = raw.models.map((m) => ({ id: m.name || m.id || '' })).filter((m) => m.id);
      } else if (Array.isArray(raw.data)) {
        items = raw.data.map((m) => ({ id: m.id, name: m.name })).filter((m) => m.id);
      }

      res.json({ data: items.slice(0, 150) });
    } catch {
      res.status(502).json({ error: `Unable to reach ${provider} models endpoint.` });
    } finally {
      clearTimeout(timer);
    }
  });

  // POST /api/chat — unified streaming SSE proxy
  app.post('/api/chat', async (req, res) => {
    const body = req.body as {
      provider?: string;
      apiKey?: string;
      model?: string;
      baseUrl?: string;
      serverAccessToken?: string;
      messages?: Array<{ role: string; content: string }>;
      max_tokens?: number;
    } | null;

    if (!body || !body.provider || !VALID_PROVIDERS.has(body.provider as ServerProviderId)) {
      res.status(400).json({ error: 'Unsupported provider. Choose openrouter, groq, cohere, or custom.' });
      return;
    }

    const provider = body.provider as ServerProviderId;
    if (!body.model || typeof body.model !== 'string' || !body.model.trim()) {
      res.status(400).json({ error: 'A model ID is required.' });
      return;
    }

    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 32) {
      res.status(400).json({ error: 'Messages must be a non-empty array (max 32 entries).' });
      return;
    }

    const sanitizedMessages = body.messages.map((m) => ({
      role: m.role === 'system' || m.role === 'assistant' ? m.role : 'user',
      content: typeof m.content === 'string' ? m.content.slice(0, 32_000) : '',
    }));

    const maxTokens = Math.min(
      4096,
      Math.max(64, typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens) ? Math.floor(body.max_tokens) : 1024)
    );

    const env = getProviderEnv();
    const { apiKey } = resolveApiKey(provider, body.apiKey, body.serverAccessToken, env);

    let validatedCustomBaseUrl: string | undefined;
    if (provider === 'custom') {
      const check = await validateCustomBaseUrl(body.baseUrl, env);
      if (!check.allowed || !check.normalizedBaseUrl) {
        res.status(403).json({ error: check.error || 'Custom endpoint is not approved.' });
        return;
      }
      validatedCustomBaseUrl = check.normalizedBaseUrl;
    } else if (!apiKey) {
      res.status(401).json({
        error: `Missing API key for ${provider}. Enter your API key in Provider Settings or switch to Offline Demo mode.`,
      });
      return;
    }

    const spec = buildUpstreamChatSpec(provider, body.model, apiKey, validatedCustomBaseUrl, env);
    const upstreamBody =
      provider === 'cohere'
        ? {
            model: spec.normalizedModel,
            messages: sanitizedMessages,
            max_tokens: maxTokens,
            stream: true,
          }
        : {
            model: spec.normalizedModel,
            messages: sanitizedMessages,
            max_tokens: maxTokens,
            stream: true,
          };

    const upstreamController = new AbortController();
    const timeoutId = setTimeout(() => upstreamController.abort(), 120_000);
    req.on('close', () => {
      if (!res.writableEnded) {
        upstreamController.abort();
      }
    });

    try {
      const upstream = await fetch(spec.url, {
        method: 'POST',
        headers: spec.headers,
        body: JSON.stringify(upstreamBody),
        redirect: 'error',
        signal: upstreamController.signal,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: sanitizeUpstreamError(upstream.status, provider) });
        return;
      }

      if (!upstream.body) {
        res.status(502).json({ error: `Provider ${provider} returned an empty stream.` });
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (res.writableEnded) break;
        const ok = res.write(Buffer.from(value));
        if (!ok) {
          await new Promise<void>((resolve) => res.once('drain', resolve));
        }
      }
      res.end();
    } catch (err) {
      if (upstreamController.signal.aborted) {
        if (!res.headersSent) {
          res.status(504).json({ error: 'Upstream inference request timed out or was cancelled.' });
        } else if (!res.writableEnded) {
          res.end();
        }
        return;
      }
      const message = `Failed to connect to upstream ${provider} endpoint.`;
      if (!res.headersSent) {
        res.status(502).json({ error: message });
      } else if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: { message } })}\n\n`);
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // Return clean JSON 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Sanitized API error handler — never echoes or logs request headers, bodies, or provider keys
  app.use(
    '/api',
    (err: { type?: string; status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err?.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload exceeds the 256 KB limit.' });
        return;
      }
      if (err?.status === 400 || err?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  const httpServer = http.createServer(app);

  // Frontend serving: Vite middleware in dev, dist/ static assets in production
  const distPath = path.resolve(__dirname, 'dist');
  const hmrDisabled = process.env.DISABLE_HMR === 'true';
  if (!IS_PROD && !process.env.FORCE_STATIC_SERVE) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Forge the Swarm server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  const safeMessage = redactSecretsForLog(err instanceof Error ? err.message : String(err));
  console.error('Failed to start Forge the Swarm server:', safeMessage);
  process.exit(1);
});
