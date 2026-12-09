import {
  PROVIDER_PRESETS,
  type AllProviderSettings,
  type ProviderId,
} from '../types/swarm';

const SETTINGS_KEY = 'forge-the-swarm:provider-settings-v1';
const ACTIVE_PROVIDER_KEY = 'forge-the-swarm:active-provider-v1';
const THEME_KEY = 'forge-the-swarm:theme-v1';

export function createDefaultProviderSettings(): AllProviderSettings {
  return {
    demo: {
      apiKey: '',
      persistKey: false,
      model: PROVIDER_PRESETS.demo.defaultModel,
    },
    openrouter: {
      apiKey: '',
      persistKey: false,
      model: PROVIDER_PRESETS.openrouter.defaultModel,
      serverAccessToken: '',
    },
    groq: {
      apiKey: '',
      persistKey: false,
      model: PROVIDER_PRESETS.groq.defaultModel,
      serverAccessToken: '',
    },
    cohere: {
      apiKey: '',
      persistKey: false,
      model: PROVIDER_PRESETS.cohere.defaultModel,
      serverAccessToken: '',
    },
    custom: {
      apiKey: '',
      persistKey: false,
      model: PROVIDER_PRESETS.custom.defaultModel,
      baseUrl: 'http://localhost:11434/v1',
      serverAccessToken: '',
    },
  };
}

export function loadActiveProvider(): ProviderId {
  try {
    const raw = localStorage.getItem(ACTIVE_PROVIDER_KEY);
    if (raw && raw in PROVIDER_PRESETS) {
      return raw as ProviderId;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'demo';
}

export function saveActiveProvider(provider: ProviderId): void {
  try {
    localStorage.setItem(ACTIVE_PROVIDER_KEY, provider);
  } catch {
    // Ignore storage write errors
  }
}

export function loadProviderSettings(): AllProviderSettings {
  const defaults = createDefaultProviderSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AllProviderSettings>;
    const merged: AllProviderSettings = { ...defaults };

    for (const id of Object.keys(defaults) as ProviderId[]) {
      const saved = parsed[id];
      if (!saved) continue;
      merged[id] = {
        ...defaults[id],
        model: typeof saved.model === 'string' && saved.model.trim() ? saved.model : defaults[id].model,
        baseUrl: typeof saved.baseUrl === 'string' ? saved.baseUrl : defaults[id].baseUrl,
        persistKey: Boolean(saved.persistKey),
        apiKey: saved.persistKey && typeof saved.apiKey === 'string' ? saved.apiKey : '',
        serverAccessToken:
          saved.persistKey && typeof saved.serverAccessToken === 'string'
            ? saved.serverAccessToken
            : '',
      };
    }
    return merged;
  } catch {
    return defaults;
  }
}

/**
 * Persists provider settings to localStorage.
 * Keys are ONLY written if persistKey === true; turning persistKey off removes stored keys immediately.
 */
export function saveProviderSettings(settings: AllProviderSettings): void {
  try {
    const toStore: AllProviderSettings = createDefaultProviderSettings();
    for (const id of Object.keys(toStore) as ProviderId[]) {
      const cur = settings[id];
      toStore[id] = {
        model: cur.model,
        baseUrl: cur.baseUrl,
        persistKey: cur.persistKey,
        apiKey: cur.persistKey ? cur.apiKey : '',
        serverAccessToken: cur.persistKey ? cur.serverAccessToken || '' : '',
      };
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(toStore));
  } catch {
    // Ignore storage errors
  }
}

export function forgetAllStoredKeys(current: AllProviderSettings): AllProviderSettings {
  const cleared: AllProviderSettings = { ...current };
  for (const id of Object.keys(cleared) as ProviderId[]) {
    cleared[id] = {
      ...cleared[id],
      apiKey: '',
      serverAccessToken: '',
      persistKey: false,
    };
  }
  saveProviderSettings(cleared);
  return cleared;
}

export function loadThemePreference(): 'dark' | 'light' {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === 'light' || raw === 'dark') return raw;
  } catch {
    // Default dark
  }
  return 'dark';
}

export function saveThemePreference(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}
