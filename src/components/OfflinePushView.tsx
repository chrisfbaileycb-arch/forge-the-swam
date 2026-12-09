import React, { useState } from 'react';
import {
  Bell,
  BellOff,
  Wifi,
  WifiOff,
  Play,
  Trash2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { OfflineQueuedPrompt, ProviderId, PushPreferences } from '../types/swarm';
import type { SwStatus } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';

interface OfflinePushViewProps {
  isOnline: boolean;
  swStatus: SwStatus;
  updateAvailable: boolean;
  onApplyUpdate: () => Promise<void>;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
  notesCount: number;
  runsCount: number;
  offlineQueue: OfflineQueuedPrompt[];
  activeProvider: ProviderId;
  activeModel: string;
  onAddQueuedPrompt: (prompt: string) => Promise<void>;
  onDispatchQueuedPrompt: (item: OfflineQueuedPrompt) => Promise<void>;
  onRemoveQueuedPrompt: (id: string) => Promise<void>;
  pushSupported: boolean;
  pushPermission: NotificationPermission;
  pushPreferences: PushPreferences;
  pushSubscriptionActive: boolean;
  pushBusy: boolean;
  pushStatusMessage: string | null;
  onEnablePush: () => Promise<boolean>;
  onDisablePush: () => Promise<void>;
  onUpdatePushPreference: (
    key: keyof Omit<PushPreferences, 'enabled'>,
    value: boolean
  ) => void;
  onSendTestNotification: () => Promise<void>;
}

export const OfflinePushView: React.FC<OfflinePushViewProps> = ({
  isOnline,
  swStatus,
  updateAvailable,
  onApplyUpdate,
  isInstallable,
  isInstalled,
  isIOS,
  onInstall,
  notesCount,
  runsCount,
  offlineQueue,
  activeProvider,
  activeModel,
  onAddQueuedPrompt,
  onDispatchQueuedPrompt,
  onRemoveQueuedPrompt,
  pushSupported,
  pushPermission,
  pushPreferences,
  pushSubscriptionActive,
  pushBusy,
  pushStatusMessage,
  onEnablePush,
  onDisablePush,
  onUpdatePushPreference,
  onSendTestNotification,
}) => {
  const [queueDraft, setQueueDraft] = useState('');
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  const handleQueueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = queueDraft.trim();
    if (!text) return;
    await onAddQueuedPrompt(text);
    setQueueDraft('');
  };

  const handleClearRuntimeCache = async () => {
    if (typeof caches === 'undefined') {
      setCacheNotice('Browser Cache Storage API is unavailable.');
      return;
    }
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    setCacheNotice(
      `Cleared ${keys.length} cached ${keys.length === 1 ? 'bucket' : 'buckets'}. Reload while online to refresh offline assets.`
    );
  };

  const swLabel: Record<SwStatus, string> = {
    unsupported: 'Not supported',
    registering: 'Registering...',
    ready: 'Active & caching',
    'offline-ready': 'Ready for offline use',
    error: 'Registration fallback',
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          Offline Support & Push Notifications
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Manage Forge the Swarm installation, offline Workbox caches, queued cloud missions, and Web Push alerts.
        </p>
      </div>

      {/* Top Row: PWA Install + Push Notifications */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* PWA & Offline Runtime Card */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#121826]">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Progressive Web App & Offline Storage
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Install Forge the Swarm on desktop or mobile for standalone launch and offline resilience.
                </p>
              </div>
              {isOnline ? (
                <Wifi className="h-5 w-5 shrink-0 text-emerald-500" aria-hidden="true" />
              ) : (
                <WifiOff className="h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" />
              )}
            </div>

            <dl className="mt-5 divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Connectivity</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {isOnline ? 'Online' : 'Offline Mode'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Service Worker</dt>
                <dd className="font-mono text-slate-900 dark:text-slate-100">{swLabel[swStatus]}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Install State</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {isInstalled
                    ? 'Installed (Standalone)'
                    : isInstallable
                      ? 'Ready to Install'
                      : 'Browser Mode'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Local IndexedDB Records</dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {notesCount} notes · {runsCount} runs · {offlineQueue.length} queued
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2.5">
              <PWAInstallButton
                isInstallable={isInstallable}
                isInstalled={isInstalled}
                isIOS={isIOS}
                onInstall={onInstall}
                showManualFallback
              />

              {updateAvailable && (
                <button
                  type="button"
                  onClick={() => void onApplyUpdate()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Apply App Update
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleClearRuntimeCache()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Clear Offline Cache
              </button>
            </div>

            {cacheNotice && (
              <p className="text-xs text-slate-600 dark:text-slate-300">{cacheNotice}</p>
            )}
          </div>
        </section>

        {/* Push Notifications Card */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#121826]">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Push Notifications
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Receive background Web Push or Service Worker alerts when long multi-agent runs finish or need attention.
                </p>
              </div>
              {pushPreferences.enabled && pushPermission === 'granted' ? (
                <Bell className="h-5 w-5 shrink-0 text-orange-500" aria-hidden="true" />
              ) : (
                <BellOff className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
              )}
            </div>

            <dl className="mt-5 divide-y divide-slate-100 text-xs dark:divide-slate-800/80">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Browser Permission</dt>
                <dd className="font-mono capitalize text-slate-900 dark:text-slate-100">
                  {pushSupported ? pushPermission : 'unsupported'}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Delivery Channel</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">
                  {pushSubscriptionActive
                    ? 'VAPID Web Push + Service Worker'
                    : pushPermission === 'granted' && pushPreferences.enabled
                      ? 'Local Service Worker Notification'
                      : 'Paused'}
                </dd>
              </div>
            </dl>

            <div className="mt-4 space-y-2.5">
              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span>Notify when five-agent swarm completes</span>
                <input
                  type="checkbox"
                  checked={pushPreferences.notifyOnComplete}
                  onChange={(e) => onUpdatePushPreference('notifyOnComplete', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span>Notify on agent error or stream interruption</span>
                <input
                  type="checkbox"
                  checked={pushPreferences.notifyOnError}
                  onChange={(e) => onUpdatePushPreference('notifyOnError', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span>Notify when offline queued prompts are ready to sync</span>
                <input
                  type="checkbox"
                  checked={pushPreferences.notifyOnOfflineSync}
                  onChange={(e) => onUpdatePushPreference('notifyOnOfflineSync', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                />
              </label>
            </div>
          </div>

          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800/80">
            <div className="flex flex-wrap items-center gap-2.5">
              {pushPreferences.enabled && pushPermission === 'granted' ? (
                <button
                  type="button"
                  onClick={() => void onDisablePush()}
                  disabled={pushBusy}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <BellOff className="h-4 w-4" aria-hidden="true" />
                  Disable Notifications
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onEnablePush()}
                  disabled={pushBusy || !pushSupported}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  Enable Push Notifications
                </button>
              )}

              <button
                type="button"
                onClick={() => void onSendTestNotification()}
                disabled={pushBusy || !pushSupported}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send Test Alert
              </button>
            </div>

            {pushStatusMessage && (
              <p role="status" className="text-xs text-slate-600 dark:text-slate-300">
                {pushStatusMessage}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Offline Prompt Queue */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#121826]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Offline Mission Queue
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Queue prompts while offline or traveling. Items persist in IndexedDB and can be launched into the five-agent DAG whenever you are ready.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Target: {activeProvider} / {activeModel}
          </span>
        </div>

        <form onSubmit={(e) => void handleQueueSubmit(e)} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="offline-queue-input" className="sr-only">
            Add a prompt to the offline queue
          </label>
          <input
            id="offline-queue-input"
            type="text"
            value={queueDraft}
            onChange={(e) => setQueueDraft(e.target.value)}
            placeholder="Draft a mission brief to save into the offline IndexedDB queue..."
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!queueDraft.trim()}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Save to Queue
          </button>
        </form>

        {offlineQueue.length === 0 ? (
          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
            No prompts currently queued. Prompts saved here survive browser restarts and offline flights.
          </p>
        ) : (
          <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800/80 dark:border-slate-800/80">
            {offlineQueue.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.prompt}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{item.provider}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.model}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onDispatchQueuedPrompt(item)}
                    aria-label={`Dispatch queued prompt "${item.prompt.slice(0, 32)}"`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-orange-500"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRemoveQueuedPrompt(item.id)}
                    aria-label={`Remove queued prompt "${item.prompt.slice(0, 32)}"`}
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-300 text-slate-500 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Third-Party Notices & Runtime Boundaries */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-[#121826] dark:text-slate-300">
        <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          <ShieldCheck className="h-4 w-4 text-orange-500" aria-hidden="true" />
          Forge the Swarm — Boundaries & Notices
        </div>
        <p className="mt-2">
          Forge the Swarm is an offline-capable multi-agent PWA adapting Ruflo Agent and Task domain entities (MIT License, Copyright 2024–2026 ruvnet) alongside Apache-2.0 multi-provider streaming proxy architecture. Agents generate text only; they do not execute shell commands, edit remote repositories, or browse external websites. Offline Demo mode is explicitly scripted local output.
        </p>
      </section>
    </div>
  );
};
