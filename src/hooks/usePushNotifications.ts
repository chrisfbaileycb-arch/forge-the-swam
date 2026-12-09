import { useCallback, useEffect, useState } from 'react';
import type { PushPreferences } from '../types/swarm';

const PREFS_KEY = 'forge-the-swarm:push-prefs-v1';

const DEFAULT_PREFS: PushPreferences = {
  enabled: false,
  notifyOnComplete: true,
  notifyOnError: true,
  notifyOnOfflineSync: true,
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function loadPrefs(): PushPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<PushPreferences>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function usePushNotifications(vapidPublicKey: string | null) {
  const [supported] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window
  );
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const [preferences, setPreferences] = useState<PushPreferences>(loadPrefs);
  const [subscriptionEndpoint, setSubscriptionEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const persistPrefs = useCallback((next: PushPreferences) => {
    setPreferences(next);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!supported || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager?.getSubscription())
      .then((sub) => {
        if (sub) {
          setSubscriptionEndpoint(sub.endpoint);
        }
      })
      .catch(() => {
        // PushManager may be unavailable in restricted contexts
      });
  }, [supported]);

  const enablePush = useCallback(async () => {
    if (!supported) {
      setStatusMessage('Notifications are not supported in this browser.');
      return false;
    }

    setBusy(true);
    setStatusMessage(null);

    try {
      const result = await Notification.requestPermission();
      setPermission(result);

      if (result !== 'granted') {
        persistPrefs({ ...preferences, enabled: false });
        setStatusMessage(
          result === 'denied'
            ? 'Notification permission was blocked. Allow notifications in your browser site settings.'
            : 'Notification permission request was dismissed.'
        );
        return false;
      }

      // Attempt real Web Push subscription if PushManager & VAPID key are available
      let endpoint: string | null = null;
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const registration = await navigator.serviceWorker.ready;
          let key = vapidPublicKey;
          if (!key) {
            const resp = await fetch('/api/push/vapid-public-key');
            if (resp.ok) {
              const data = (await resp.json()) as { publicKey?: string };
              key = data.publicKey || null;
            }
          }

          if (key) {
            let sub = await registration.pushManager.getSubscription();
            if (!sub) {
              sub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(key),
              });
            }
            const jsonSub = sub.toJSON();
            if (jsonSub.endpoint && jsonSub.keys?.p256dh && jsonSub.keys?.auth) {
              await fetch('/api/push/subscribe', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'ForgeTheSwarm',
                },
                body: JSON.stringify(jsonSub),
              });
              endpoint = jsonSub.endpoint;
              setSubscriptionEndpoint(endpoint);
            }
          }
        } catch {
          // Local Service Worker notifications still work even when browser push relay is unavailable
        }
      }

      persistPrefs({ ...preferences, enabled: true });
      setStatusMessage(
        endpoint
          ? 'Web Push subscription active. Background alerts will be delivered.'
          : 'Browser notifications enabled. Local Service Worker alerts are active.'
      );
      return true;
    } catch {
      setStatusMessage('Could not enable notifications in this browser context.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [persistPrefs, preferences, supported, vapidPublicKey]);

  const disablePush = useCallback(async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          const endpoint = sub.endpoint;
          await sub.unsubscribe();
          await fetch('/api/push/unsubscribe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ForgeTheSwarm',
            },
            body: JSON.stringify({ endpoint }),
          }).catch(() => {});
        }
      }
      setSubscriptionEndpoint(null);
      persistPrefs({ ...preferences, enabled: false });
      setStatusMessage('Push notifications paused.');
    } finally {
      setBusy(false);
    }
  }, [persistPrefs, preferences]);

  const sendNotification = useCallback(
    async (opts: { title: string; body: string; tag?: string; runId?: string; force?: boolean }) => {
      if (!supported) return false;
      if (!opts.force && (!preferences.enabled || permission !== 'granted')) return false;
      if (permission !== 'granted') return false;

      // 1. Try server Web Push delivery if subscribed and online
      if (subscriptionEndpoint && navigator.onLine) {
        try {
          const resp = await fetch('/api/push/notify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'ForgeTheSwarm',
            },
            body: JSON.stringify({
              endpoint: subscriptionEndpoint,
              title: opts.title,
              body: opts.body,
              tag: opts.tag,
              runId: opts.runId,
            }),
          });
          if (resp.ok) {
            const data = (await resp.json()) as { delivered?: number };
            if (data.delivered && data.delivered > 0) {
              return true;
            }
          }
        } catch {
          // Fall back to Service Worker local notification below
        }
      }

      // 2. Fallback to Service Worker showNotification (works offline!)
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(opts.title, {
            body: opts.body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: opts.tag || 'forge-swarm-alert',
            data: { url: '/', runId: opts.runId || null },
          });
          return true;
        } catch {
          // Fall through to Window Notification API
        }
      }

      try {
        new Notification(opts.title, {
          body: opts.body,
          icon: '/pwa-192x192.png',
          tag: opts.tag || 'forge-swarm-alert',
        });
        return true;
      } catch {
        return false;
      }
    },
    [permission, preferences.enabled, subscriptionEndpoint, supported]
  );

  const updatePreference = useCallback(
    (key: keyof Omit<PushPreferences, 'enabled'>, value: boolean) => {
      persistPrefs({ ...preferences, [key]: value });
    },
    [persistPrefs, preferences]
  );

  return {
    supported,
    permission,
    preferences,
    subscriptionEndpoint,
    busy,
    statusMessage,
    enablePush,
    disablePush,
    updatePreference,
    sendNotification,
  };
}
