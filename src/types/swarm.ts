export type ProviderId = 'demo' | 'openrouter' | 'groq' | 'cohere' | 'custom';

export type AgentRole = 'planner' | 'researcher' | 'architect' | 'reviewer' | 'synthesizer';

export type AgentLifecycleState = 'idle' | 'busy' | 'completed' | 'failed';

export type TaskStatus =
  | 'pending'
  | 'ready'
  | 'running'
  | 'retrying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface ProviderPresetModel {
  id: string;
  label: string;
  tier: string;
}

export interface ProviderSettings {
  apiKey: string;
  persistKey: boolean;
  model: string;
  baseUrl?: string;
  serverAccessToken?: string;
}

export type AllProviderSettings = Record<ProviderId, ProviderSettings>;

export interface AgentTaskRecord {
  id: string;
  role: AgentRole;
  title: string;
  agentName: string;
  capabilities: string[];
  dependencies: AgentRole[];
  status: TaskStatus;
  output: string;
  error?: string;
  retries: number;
  maxRetries: number;
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  tokenEstimate: number;
}

export interface SwarmRunRecord {
  id: string;
  prompt: string;
  provider: ProviderId;
  model: string;
  tierLabel: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  createdAt: number;
  completedAt?: number;
  attachedNoteIds: string[];
  attachedNoteTitles: string[];
  tasks: Record<AgentRole, AgentTaskRecord>;
  totalCalls: number;
  errorSummary?: string;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  content: string;
  keywords: string[];
  createdAt: number;
  updatedAt: number;
}

export interface OfflineQueuedPrompt {
  id: string;
  prompt: string;
  provider: ProviderId;
  model: string;
  useKnowledge: boolean;
  createdAt: number;
  status: 'queued' | 'dispatched' | 'failed';
}

export interface PushPreferences {
  enabled: boolean;
  notifyOnComplete: boolean;
  notifyOnError: boolean;
  notifyOnOfflineSync: boolean;
}

export interface ProviderCatalogResponse {
  data: Array<{ id: string; name?: string }>;
}

export interface ServerCapabilities {
  ollamaBridgeConfigured: boolean;
  ollamaBridgeUrl: string | null;
  pushConfigured: boolean;
  vapidPublicKey: string | null;
}

export const PROVIDER_PRESETS: Record<ProviderId, {
  name: string;
  shortLabel: string;
  defaultModel: string;
  defaultTier: string;
  requiresKey: boolean;
  models: ProviderPresetModel[];
}> = {
  demo: {
    name: 'Offline Demo (Scripted)',
    shortLabel: 'Offline Demo',
    defaultModel: 'forge-swarm/scripted-dag-v1',
    defaultTier: 'Local Scripted',
    requiresKey: false,
    models: [
      { id: 'forge-swarm/scripted-dag-v1', label: 'Scripted 5-Agent DAG (Offline)', tier: 'Local Scripted' },
    ],
  },
  openrouter: {
    name: 'OpenRouter',
    shortLabel: 'OpenRouter',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct',
    defaultTier: 'Balanced Preset',
    requiresKey: true,
    models: [
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct', tier: 'Balanced Preset' },
      { id: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', tier: 'Reasoning Preset' },
      { id: 'google/gemini-2.0-flash-001', label: 'Gemini 2.0 Flash', tier: 'Fast Preset' },
      { id: 'mistralai/mistral-small-24b-instruct-2501', label: 'Mistral Small 24B', tier: 'Economy Preset' },
    ],
  },
  groq: {
    name: 'Groq',
    shortLabel: 'Groq',
    defaultModel: 'groq/llama-3.3-70b-versatile',
    defaultTier: 'Fast Preset',
    requiresKey: true,
    models: [
      { id: 'groq/llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', tier: 'Fast Preset' },
      { id: 'groq/llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant', tier: 'Ultra-Fast Preset' },
    ],
  },
  cohere: {
    name: 'Cohere v2',
    shortLabel: 'Cohere',
    defaultModel: 'command-r-plus-08-2024',
    defaultTier: 'Reasoning Preset',
    requiresKey: true,
    models: [
      { id: 'command-r-plus-08-2024', label: 'Command R+ (08-2024)', tier: 'Reasoning Preset' },
      { id: 'command-r-08-2024', label: 'Command R (08-2024)', tier: 'Balanced Preset' },
      { id: 'command-a-03-2025', label: 'Command A (03-2025)', tier: 'Reasoning Preset' },
    ],
  },
  custom: {
    name: 'Custom / Ollama Bridge',
    shortLabel: 'Custom API',
    defaultModel: 'llama3.2:latest',
    defaultTier: 'Custom Preset',
    requiresKey: false,
    models: [
      { id: 'llama3.2:latest', label: 'Llama 3.2 (Ollama Preset)', tier: 'Custom Preset' },
      { id: 'qwen2.5-coder:14b', label: 'Qwen 2.5 Coder 14B', tier: 'Custom Preset' },
    ],
  },
};

export function getPresetTierLabel(provider: ProviderId, modelId: string): string {
  const preset = PROVIDER_PRESETS[provider];
  const match = preset.models.find((m) => m.id === modelId);
  return match ? match.tier : preset.defaultTier;
}
