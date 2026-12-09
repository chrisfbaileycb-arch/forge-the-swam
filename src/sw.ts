/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope;

self.skipWaiting();
clientsClaim();

// Precache Vite-built static assets injected by vite-plugin-pwa
precacheAndRoute(self.__WB_MANIFEST || []);
cleanupOutdatedCaches();

// Navigation fallback for offline SPA reloads
try {
  const navHandler = createHandlerBoundToURL('/index.html');
  registerRoute(
    new NavigationRoute(navHandler, {
      denylist: [/^\/api\//],
    })
  );
} catch {
  // In dev mode without precached index.html, fall back to NetworkFirst navigation caching
  registerRoute(
    ({ request }) => request.mode === 'navigate',
    new NetworkFirst({
      cacheName: 'forge-swarm-pages-v1',
      networkTimeoutSeconds: 4,
    })
  );
}

// Cache Google Fonts stylesheets and font files for crisp offline typography
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'forge-google-fonts-css',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'forge-google-fonts-files',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 }),
    ],
  })
);

// Cache non-sensitive read-only provider capabilities response for offline status display
registerRoute(
  ({ url, request }) => url.pathname === '/api/providers' && request.method === 'GET',
  new NetworkFirst({
    cacheName: 'forge-api-providers-v1',
    networkTimeoutSeconds: 3,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 5, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  })
);

interface PushPayload {
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  runId?: string;
}

// Web Push notification handler
self.addEventListener('push', (event) => {
  let payload: PushPayload = {
    title: 'Forge the Swarm',
    body: 'A swarm workflow event occurred.',
    tag: 'forge-swarm-notification',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json() as PushPayload;
      payload = { ...payload, ...parsed };
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  const options: NotificationOptions = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || 'forge-swarm-notification',
    data: {
      url: payload.url || '/',
      runId: payload.runId || null,
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title || 'Forge the Swarm', options));
});

// Handle clicking a notification to focus or open Forge the Swarm
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && typeof event.notification.data.url === 'string')
    ? event.notification.data.url
    : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({
            type: 'FORGE_NOTIFICATION_CLICK',
            runId: event.notification.data?.runId ?? null,
            url: targetUrl,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

// Listen for client messages to show local/offline notifications or clear runtime caches
self.addEventListener('message', (event) => {
  const data = event.data as { type?: string; payload?: PushPayload } | null;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  if (data.type === 'FORGE_LOCAL_NOTIFY' && data.payload) {
    event.waitUntil(
      self.registration.showNotification(data.payload.title || 'Forge the Swarm', {
        body: data.payload.body || 'Swarm status updated.',
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: data.payload.tag || 'forge-swarm-local',
        data: {
          url: data.payload.url || '/',
          runId: data.payload.runId || null,
        },
      })
    );
  }
});
