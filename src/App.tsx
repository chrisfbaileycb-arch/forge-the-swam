import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  SlidersHorizontal,
  Layers,
  BookOpen,
  History,
  BellRing,
  BookmarkPlus,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  PROVIDER_PRESETS,
  getPresetTierLabel,
  type AgentRole,
  type AllProviderSettings,
  type KnowledgeNote,
  type OfflineQueuedPrompt,
  type ProviderId,
  type ServerCapabilities,
  type SwarmRunRecord,
} from './types/swarm';
import { createIdleRunTemplate, executeSwarmDag } from './lib/orchestrator';
import { retrieveRelevantNotes, STARTER_BRIEFS } from './lib/knowledge';
import {
  deleteNote,
  deleteQueuedPrompt,
  deleteRun,
  loadNotes,
  loadOfflineQueue,
  loadRuns,
  saveNote,
  saveQueuedPrompt,
  saveRun,
} from './lib/db';
import {
  forgetAllStoredKeys,
  loadActiveProvider,
  loadProviderSettings,
  loadThemePreference,
  saveActiveProvider,
  saveProviderSettings,
  saveThemePreference,
} from './lib/settings-storage';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePushNotifications } from './hooks/usePushNotifications';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { SwarmDagBoard } from './components/SwarmDagBoard';
import { AgentOutputPanel } from './components/AgentOutputPanel';
import { ProviderDrawer } from './components/ProviderDrawer';
import { KnowledgeVaultView } from './components/KnowledgeVaultView';
import { RunHistoryView } from './components/RunHistoryView';
import { OfflinePushView } from './components/OfflinePushView';

type ActiveTab = 'workspace' | 'knowledge' | 'history' | 'offline';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');
  const [theme, setTheme] = useState<'dark' | 'light'>(loadThemePreference);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [activeProvider, setActiveProvider] = useState<ProviderId>(loadActiveProvider);
  const [providerSettings, setProviderSettings] =
    useState<AllProviderSettings>(loadProviderSettings);

  const [prompt, setPrompt] = useState('');
  const [useKnowledge, setUseKnowledge] = useState(true);
  const [selectedRole, setSelectedRole] = useState<AgentRole | 'all'>('all');
  const [isRunning, setIsRunning] = useState(false);
  const [inlinePromptError, setInlinePromptError] = useState<string | null>(null);

  const [notes, setNotes] = useState<KnowledgeNote[]>([]);
  const [runs, setRuns] = useState<SwarmRunRecord[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedPrompt[]>([]);
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);

  const [activeRun, setActiveRun] = useState<SwarmRunRecord>(() =>
    createIdleRunTemplate(
      loadActiveProvider(),
      loadProviderSettings()[loadActiveProvider()].model
    )
  );

  const abortRef = useRef<AbortController | null>(null);
  const wasOfflineRef = useRef<boolean>(false);

  const isOnline = useOnlineStatus();
  const pwa = usePWAInstall();
  const push = usePushNotifications(capabilities?.vapidPublicKey ?? null);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

  // Load IndexedDB stores & server capabilities on mount
  useEffect(() => {
    void loadNotes().then(setNotes);
    void loadRuns().then(setRuns);
    void loadOfflineQueue().then(setOfflineQueue);

    fetch('/api/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ServerCapabilities | null) => {
        if (data) setCapabilities(data);
      })
      .catch(() => {
        // Offline or unreachable — cached capabilities or null fallback
      });
  }, []);

  // Listen for Service Worker notification clicks to jump straight to a completed run
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const handler = (event: MessageEvent) => {
      const msg = event.data as { type?: string; runId?: string | null } | null;
      if (msg?.type === 'FORGE_NOTIFICATION_CLICK') {
        if (msg.runId) {
          const found = runs.find((r) => r.id === msg.runId);
          if (found) {
            setActiveRun(found);
            setActiveTab('workspace');
          }
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handler);
    return () => navigator.serviceWorker.removeEventListener('message', handler);
  }, [runs]);

  // Notify user when returning online with queued offline prompts
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current && offlineQueue.length > 0) {
      wasOfflineRef.current = false;
      if (push.preferences.notifyOnOfflineSync) {
        void push.sendNotification({
          title: 'Forge the Swarm — Back Online',
          body: `${offlineQueue.length} queued offline ${offlineQueue.length === 1 ? 'prompt is' : 'prompts are'} ready to run.`,
          tag: 'forge-offline-sync',
        });
      }
    }
  }, [isOnline, offlineQueue.length, push]);

  const currentProviderCfg = providerSettings[activeProvider];
  const currentTierLabel = getPresetTierLabel(activeProvider, currentProviderCfg.model);

  const matchedNotesCount = useMemo(() => {
    if (!useKnowledge || !prompt.trim()) return 0;
    return retrieveRelevantNotes(prompt, notes, 4).length;
  }, [notes, prompt, useKnowledge]);

  const handleSelectProvider = (next: ProviderId) => {
    setActiveProvider(next);
    saveActiveProvider(next);
    setInlinePromptError(null);
    if (!isRunning && activeRun.id === 'idle-preview') {
      setActiveRun(createIdleRunTemplate(next, providerSettings[next].model));
    }
  };

  const handleSaveSettings = (next: AllProviderSettings) => {
    setProviderSettings(next);
    saveProviderSettings(next);
    setInlinePromptError(null);
    if (!isRunning && activeRun.id === 'idle-preview') {
      setActiveRun(createIdleRunTemplate(activeProvider, next[activeProvider].model));
    }
  };

  const handleForgetAllKeys = () => {
    const cleared = forgetAllStoredKeys(providerSettings);
    setProviderSettings(cleared);
  };

  const handleQueuePrompt = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const item: OfflineQueuedPrompt = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `queue-${Date.now()}`,
        prompt: clean,
        provider: activeProvider,
        model: currentProviderCfg.model,
        useKnowledge,
        createdAt: Date.now(),
        status: 'queued',
      };
      await saveQueuedPrompt(item);
      setOfflineQueue((prev) => [...prev, item]);
    },
    [activeProvider, currentProviderCfg.model, useKnowledge]
  );

  const executePrompt = useCallback(
    async (missionText: string, overrideProvider?: ProviderId) => {
      const trimmed = missionText.trim();
      if (!trimmed) {
        setInlinePromptError('Enter a mission brief before starting the swarm.');
        return;
      }

      const targetProvider = overrideProvider ?? activeProvider;
      const targetConfig = providerSettings[targetProvider];

      if (targetProvider !== 'demo' && !isOnline) {
        await handleQueuePrompt(trimmed);
        setInlinePromptError(
          'You are offline. Saved this cloud prompt to your Offline Queue, or switch to Offline Demo mode to run locally right now.'
        );
        return;
      }

      setInlinePromptError(null);
      setIsRunning(true);
      setSelectedRole('all');

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const finalRun = await executeSwarmDag({
          prompt: trimmed,
          provider: targetProvider,
          providerSettings: targetConfig,
          notes,
          useKnowledge,
          signal: controller.signal,
          onUpdate: (snapshot) => {
            setActiveRun(snapshot);
          },
        });

        setActiveRun(finalRun);
        await saveRun(finalRun);
        setRuns((prev) => [finalRun, ...prev.filter((r) => r.id !== finalRun.id)]);

        if (finalRun.status === 'completed' && push.preferences.notifyOnComplete) {
          void push.sendNotification({
            title: 'Forge the Swarm — Run Complete',
            body: `All 5 agents finished "${trimmed.slice(0, 80)}${trimmed.length > 80 ? '...' : ''}"`,
            tag: `forge-run-${finalRun.id}`,
            runId: finalRun.id,
          });
        } else if (finalRun.status === 'failed' && push.preferences.notifyOnError) {
          void push.sendNotification({
            title: 'Forge the Swarm — Run Interrupted',
            body: finalRun.errorSummary || 'An agent encountered an error.',
            tag: `forge-err-${finalRun.id}`,
            runId: finalRun.id,
          });
        }
      } finally {
        abortRef.current = null;
        setIsRunning(false);
      }
    },
    [activeProvider, handleQueuePrompt, isOnline, notes, providerSettings, push, useKnowledge]
  );

  const handleCancelRun = () => {
    abortRef.current?.abort();
  };

  const handleSaveNote = async (note: KnowledgeNote) => {
    await saveNote(note);
    setNotes((prev) => {
      const rest = prev.filter((n) => n.id !== note.id);
      return [note, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  };

  const handleDeleteNote = async (id: string) => {
    await deleteNote(id);
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleDeleteRun = async (id: string) => {
    await deleteRun(id);
    setRuns((prev) => prev.filter((r) => r.id !== id));
  };

  const handleRemoveQueued = async (id: string) => {
    await deleteQueuedPrompt(id);
    setOfflineQueue((prev) => prev.filter((q) => q.id !== id));
  };

  const handleDispatchQueued = async (item: OfflineQueuedPrompt) => {
    await handleRemoveQueued(item.id);
    setPrompt(item.prompt);
    setActiveTab('workspace');
    await executePrompt(item.prompt, item.provider);
  };

  const handleSendTestAlert = async () => {
    if (push.permission !== 'granted') {
      const ok = await push.enablePush();
      if (!ok) return;
    }
    await push.sendNotification({
      title: 'Forge the Swarm — Test Notification',
      body: 'Push alerts are working. You will be notified when multi-agent DAG workflows finish.',
      tag: 'forge-test-alert',
      force: true,
    });
  };

  const navItems: Array<{ id: ActiveTab; label: string; mobileLabel: string; icon: React.ReactNode }> = [
    { id: 'workspace', label: 'Workspace', mobileLabel: 'Swarm', icon: <Layers className="h-5 w-5" aria-hidden="true" /> },
    { id: 'knowledge', label: 'Knowledge', mobileLabel: 'Notes', icon: <BookOpen className="h-5 w-5" aria-hidden="true" /> },
    { id: 'history', label: 'History', mobileLabel: 'History', icon: <History className="h-5 w-5" aria-hidden="true" /> },
    { id: 'offline', label: 'Offline & Push', mobileLabel: 'PWA', icon: <BellRing className="h-5 w-5" aria-hidden="true" /> },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#workspace"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('workspace');
            }}
            className="flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            <img
              src="/icon.svg"
              alt=""
              aria-hidden="true"
              className="h-7 w-7 rounded-md"
            />
            Forge the Swarm
          </a>

          {/* Zone 2: 4 single-line text nav links (Desktop) */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 md:flex"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-orange-500"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Provider and Workspace Settings"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{PROVIDER_PRESETS[activeProvider].shortLabel}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Connectivity & Offline Sync Banner */}
      <OfflineBanner
        isOnline={isOnline}
        queuedCount={offlineQueue.length}
        onOpenOfflineHub={() => setActiveTab('offline')}
      />

      {/* Main Content Area */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-16">
        {activeTab === 'workspace' && (
          <div className="space-y-6">
            {/* Workspace Header & Mission Composer */}
            <section
              aria-label="Mission composer"
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#121826]"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 sm:text-2xl">
                    Multi-Agent DAG Workspace
                  </h1>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Orchestrate five Ruflo agents in parallel with local IndexedDB grounding, offline resilience, and streaming inference.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <PWAInstallButton
                    isInstallable={pwa.isInstallable}
                    isInstalled={pwa.isInstalled}
                    isIOS={pwa.isIOS}
                    onInstall={pwa.install}
                    showManualFallback
                  />
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executePrompt(prompt);
                }}
                className="mt-4 space-y-3"
              >
                <label htmlFor="swarm-prompt-input" className="sr-only">
                  Enter mission brief for the five-agent swarm
                </label>
                <textarea
                  id="swarm-prompt-input"
                  rows={3}
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    if (inlinePromptError) setInlinePromptError(null);
                  }}
                  placeholder="Describe the engineering plan, architecture review, or research mission for Forge the Swarm..."
                  className="w-full resize-y rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-[#0B0F17]"
                />

                {/* Starter Briefs — 4-Card Title + Subtitle Grid */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Starter briefs
                  </span>
                  <div
                    role="group"
                    aria-label="Starter mission briefs"
                    className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
                  >
                    {STARTER_BRIEFS.map((brief) => {
                      const isSelected = prompt.trim() === brief.prompt;
                      return (
                        <button
                          key={brief.id}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setPrompt(brief.prompt);
                            setInlinePromptError(null);
                            if (brief.enableKnowledgeVault) {
                              setUseKnowledge(true);
                            }
                          }}
                          className={`group flex min-h-[72px] flex-col items-start justify-start gap-1 rounded-lg border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${
                            isSelected
                              ? 'border-orange-500/80 bg-orange-50/70 dark:border-orange-500/70 dark:bg-orange-500/10'
                              : 'border-slate-200 bg-slate-50/80 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-[#0B0F17]/75 dark:hover:border-slate-700 dark:hover:bg-[#0E1420]'
                          }`}
                        >
                          <span
                            className={`font-display text-xs font-semibold leading-snug ${
                              isSelected
                                ? 'text-orange-700 dark:text-orange-300'
                                : 'text-slate-900 group-hover:text-orange-600 dark:text-slate-100 dark:group-hover:text-orange-400'
                            }`}
                          >
                            {brief.title}
                          </span>
                          <span
                            title={brief.subtitle}
                            className="line-clamp-2 w-full text-[11px] leading-snug text-slate-500 dark:text-slate-400"
                          >
                            {brief.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {inlinePromptError && (
                  <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                    {inlinePromptError}
                  </p>
                )}

                {/* Controls Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={useKnowledge}
                      onChange={(e) => setUseKnowledge(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                    />
                    <span>
                      Ground with Knowledge Vault
                      <span className="ml-1.5 font-mono text-slate-400 tabular-nums">
                        ({matchedNotesCount} matched / {notes.length} stored)
                      </span>
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {!isRunning && prompt.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleQueuePrompt(prompt).then(() => setPrompt(''));
                        }}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                        Queue Offline
                      </button>
                    )}

                    {isRunning ? (
                      <button
                        type="button"
                        onClick={handleCancelRun}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-500 whitespace-nowrap shrink-0"
                      >
                        <Square className="h-4 w-4" aria-hidden="true" />
                        Cancel Run
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-orange-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        Run Swarm
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </section>

            {/* Primary 2-Column Split: DAG Graph + Live Output Stream */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <SwarmDagBoard
                  tasks={activeRun.tasks}
                  selectedRole={selectedRole}
                  onSelectRole={setSelectedRole}
                />
              </div>
              <div className="lg:col-span-7">
                <AgentOutputPanel
                  run={activeRun}
                  selectedRole={selectedRole}
                  onOpenSettings={() => setDrawerOpen(true)}
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'knowledge' && (
          <KnowledgeVaultView
            notes={notes}
            currentPrompt={prompt}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />
        )}

        {activeTab === 'history' && (
          <RunHistoryView
            runs={runs}
            notes={notes}
            onInspectRun={(run) => {
              setActiveRun(run);
              setSelectedRole('all');
              setActiveTab('workspace');
            }}
            onRerunPrompt={(text) => {
              setPrompt(text);
              setActiveTab('workspace');
            }}
            onDeleteRun={handleDeleteRun}
          />
        )}

        {activeTab === 'offline' && (
          <OfflinePushView
            isOnline={isOnline}
            swStatus={pwa.swStatus}
            updateAvailable={pwa.updateAvailable}
            onApplyUpdate={pwa.applyUpdate}
            isInstallable={pwa.isInstallable}
            isInstalled={pwa.isInstalled}
            isIOS={pwa.isIOS}
            onInstall={pwa.install}
            notesCount={notes.length}
            runsCount={runs.length}
            offlineQueue={offlineQueue}
            activeProvider={activeProvider}
            activeModel={currentProviderCfg.model}
            onAddQueuedPrompt={handleQueuePrompt}
            onDispatchQueuedPrompt={handleDispatchQueued}
            onRemoveQueuedPrompt={handleRemoveQueued}
            pushSupported={push.supported}
            pushPermission={push.permission}
            pushPreferences={push.preferences}
            pushSubscriptionActive={Boolean(push.subscriptionEndpoint)}
            pushBusy={push.busy}
            pushStatusMessage={push.statusMessage}
            onEnablePush={push.enablePush}
            onDisablePush={push.disablePush}
            onUpdatePushPreference={push.updatePreference}
            onSendTestNotification={handleSendTestAlert}
          />
        )}
      </main>

      {/* Compact Desktop Bottom Status Bar (Model ID, Preset Tier, Connectivity) */}
      <footer className="hidden border-t border-slate-200 bg-white px-6 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0E1420] dark:text-slate-400 md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {PROVIDER_PRESETS[activeProvider].name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono truncate">{currentProviderCfg.model}</span>
            <span aria-hidden="true">·</span>
            <span title="Tier labels are provider presets, not measured latency benchmarks.">
              {currentTierLabel}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1.5">
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              )}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>Forge the Swarm × Ruflo</span>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Tab Bar (< md, keeps aggregate sticky height under 15% of mobile viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/95 md:hidden pb-safe"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-orange-600 dark:text-orange-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.icon}
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Responsive Right Drawer for Provider & API Settings */}
      <ProviderDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        activeProvider={activeProvider}
        onSelectProvider={handleSelectProvider}
        settings={providerSettings}
        onSaveSettings={handleSaveSettings}
        onForgetAllKeys={handleForgetAllKeys}
        capabilities={capabilities}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      />
    </div>
  );
}
