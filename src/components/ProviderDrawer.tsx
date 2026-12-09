import React, { useState } from 'react';
import {
  X,
  RefreshCw,
  Trash2,
  ShieldAlert,
  Sun,
  Moon,
  Check,
  Server,
} from 'lucide-react';
import {
  PROVIDER_PRESETS,
  type AllProviderSettings,
  type ProviderId,
  type ServerCapabilities,
} from '../types/swarm';

interface ProviderDrawerProps {
  open: boolean;
  onClose: () => void;
  activeProvider: ProviderId;
  onSelectProvider: (provider: ProviderId) => void;
  settings: AllProviderSettings;
  onSaveSettings: (next: AllProviderSettings) => void;
  onForgetAllKeys: () => void;
  capabilities: ServerCapabilities | null;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const PROVIDER_ORDER: ProviderId[] = ['demo', 'openrouter', 'groq', 'cohere', 'custom'];

export const ProviderDrawer: React.FC<ProviderDrawerProps> = ({
  open,
  onClose,
  activeProvider,
  onSelectProvider,
  settings,
  onSaveSettings,
  onForgetAllKeys,
  capabilities,
  theme,
  onToggleTheme,
}) => {
  const [draft, setDraft] = useState<AllProviderSettings>(settings);
  const [catalogModels, setCatalogModels] = useState<Array<{ id: string; name?: string }>>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState(false);

  // Sync draft when drawer opens or settings reset externally
  React.useEffect(() => {
    if (open) {
      setDraft(settings);
      setCatalogError(null);
      setSavedFeedback(false);
    }
  }, [open, settings]);

  if (!open) return null;

  const current = draft[activeProvider];
  const preset = PROVIDER_PRESETS[activeProvider];

  const updateCurrent = (patch: Partial<AllProviderSettings[ProviderId]>) => {
    setDraft((prev) => ({
      ...prev,
      [activeProvider]: {
        ...prev[activeProvider],
        ...patch,
      },
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings(draft);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 1800);
  };

  const handleFetchModels = async () => {
    if (activeProvider === 'demo') return;
    setLoadingModels(true);
    setCatalogError(null);
    try {
      const resp = await fetch('/api/models', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ForgeTheSwarm',
        },
        body: JSON.stringify({
          provider: activeProvider,
          apiKey: current.apiKey || undefined,
          baseUrl: activeProvider === 'custom' ? current.baseUrl : undefined,
          serverAccessToken: current.serverAccessToken || undefined,
        }),
      });
      const data = (await resp.json()) as { data?: Array<{ id: string; name?: string }>; error?: string };
      if (!resp.ok) {
        setCatalogError(data.error || `Failed to load ${preset.name} model catalog.`);
        return;
      }
      setCatalogModels(data.data || []);
    } catch {
      setCatalogError('Network error while contacting /api/models. You can still type any model ID manually.');
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-drawer-title"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F1522]">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2
              id="provider-drawer-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50"
            >
              Provider & Workspace Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Configure inference transport, models, and opt-in key storage.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close provider settings"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Appearance */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Interface Theme
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Currently using {theme === 'dark' ? 'Dark Slate' : 'Light Slate'}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  Light Mode
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  Dark Mode
                </>
              )}
            </button>
          </div>

          {/* Provider Switcher */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Active Inference Provider
            </span>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {PROVIDER_ORDER.map((id) => {
                const info = PROVIDER_PRESETS[id];
                const isSelected = activeProvider === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSelectProvider(id);
                      setCatalogModels([]);
                      setCatalogError(null);
                    }}
                    className={`min-h-[42px] rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      isSelected
                        ? 'border-orange-500 bg-orange-500/10 text-orange-700 dark:text-orange-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {info.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {activeProvider === 'demo' ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
              <strong className="font-semibold text-slate-900 dark:text-slate-100">
                Offline Scripted Demo Mode
              </strong>
              <p className="mt-1">
                Runs the complete five-agent Ruflo DAG locally in your browser with simulated streaming output. Ideal for testing offline workflows, Knowledge Vault grounding, and push notifications without an API key. This mode is scripted, not live remote AI inference.
              </p>
            </div>
          ) : (
            <>
              {/* Model Selection */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="provider-model-input"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Model ID
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleFetchModels()}
                    disabled={loadingModels}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-600 hover:text-orange-500 disabled:opacity-50 dark:text-orange-400"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Fetch Catalog
                  </button>
                </div>

                <input
                  id="provider-model-input"
                  type="text"
                  value={current.model}
                  onChange={(e) => updateCurrent({ model: e.target.value })}
                  placeholder={preset.defaultModel}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="provider-preset-select"
                    className="block text-xs text-slate-500 dark:text-slate-400"
                  >
                    Quick Preset or Loaded Catalog
                  </label>
                  <select
                    id="provider-preset-select"
                    value={current.model}
                    onChange={(e) => updateCurrent({ model: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <optgroup label="Curated Presets (tier labels are presets, not benchmarks)">
                      {preset.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} — {m.tier}
                        </option>
                      ))}
                    </optgroup>
                    {catalogModels.length > 0 && (
                      <optgroup label={`Live ${preset.name} Catalog`}>
                        {catalogModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {catalogError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {catalogError}
                  </p>
                )}
              </div>

              {/* Custom Base URL & Ollama Boundary */}
              {activeProvider === 'custom' && (
                <div className="space-y-2.5">
                  <label
                    htmlFor="custom-base-url"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Custom OpenAI-Compatible Base URL (include /v1)
                  </label>
                  <input
                    id="custom-base-url"
                    type="url"
                    value={current.baseUrl || ''}
                    onChange={(e) => updateCurrent({ baseUrl: e.target.value })}
                    placeholder="https://inference.example/v1"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />

                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Server className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Ollama & Custom Endpoint Network Boundary
                    </div>
                    <p className="mt-1">
                      From a hosted server proxy, <code className="font-mono">localhost:11434</code> refers to the hosting server—not your local laptop. Custom origins require server-side <code className="font-mono">CUSTOM_API_ORIGINS</code> approval, and Ollama bridges require <code className="font-mono">OLLAMA_BRIDGE_URL</code>.
                    </p>
                    <p className="mt-1.5 font-medium">
                      Server bridge status:{' '}
                      {capabilities?.ollamaBridgeConfigured
                        ? `Configured (${capabilities.ollamaBridgeUrl})`
                        : 'Not configured on this server'}
                    </p>
                  </div>
                </div>
              )}

              {/* API Key */}
              <div className="space-y-2">
                <label
                  htmlFor="provider-api-key"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {preset.name} API Key {preset.requiresKey ? '' : '(Optional)'}
                </label>
                <input
                  id="provider-api-key"
                  type="password"
                  autoComplete="off"
                  value={current.apiKey}
                  onChange={(e) => updateCurrent({ apiKey: e.target.value })}
                  placeholder={preset.requiresKey ? 'Enter your API key...' : 'Optional bearer key'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Optional Server Access Token */}
              <div className="space-y-2">
                <label
                  htmlFor="provider-server-token"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Server Credit Access Token (Optional)
                </label>
                <input
                  id="provider-server-token"
                  type="password"
                  autoComplete="off"
                  value={current.serverAccessToken || ''}
                  onChange={(e) => updateCurrent({ serverAccessToken: e.target.value })}
                  placeholder="Only if operator enabled server-funded access"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {/* Opt-In Key Persistence */}
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={current.persistKey}
                    onChange={(e) => updateCurrent({ persistKey: e.target.checked })}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  <span className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    <strong className="block font-semibold text-slate-900 dark:text-slate-100">
                      Remember key on this device (opt-in, unencrypted localStorage)
                    </strong>
                    Uncheck and click Save to immediately remove this provider&apos;s stored key. Keys are never logged by the proxy or included in workspace exports.
                  </span>
                </label>
              </div>
            </>
          )}

          {/* Save & Forget Actions */}
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
            >
              {savedFeedback ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Settings Saved
                </>
              ) : (
                'Save Provider Settings'
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onForgetAllKeys();
                setSavedFeedback(false);
              }}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-500/10 dark:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Forget All Saved Keys
            </button>

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Use short-lived, restricted API keys on trusted devices. Proxy calls enforce a 256 KB body limit, 4,096 token output cap, and 120s timeout.
              </span>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
