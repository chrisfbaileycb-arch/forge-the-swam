import type {
  AgentRole,
  AgentTaskRecord,
  KnowledgeNote,
  ProviderId,
  ProviderSettings,
  SwarmRunRecord,
} from '../types/swarm';
import { getPresetTierLabel } from '../types/swarm';
import { RufloAgent } from '../vendor/ruflo/agent';
import { RufloTask } from '../vendor/ruflo/task';
import { formatNotesForPrompt, retrieveRelevantNotes } from './knowledge';
import { IncrementalSseParser } from './sse-parser';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamInferenceRequest {
  provider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  serverAccessToken?: string;
  messages: ChatMessage[];
  role: AgentRole;
  prompt: string;
  knowledgeSummary: string;
  upstreamOutputs: Partial<Record<AgentRole, string>>;
  maxTokens: number;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
}

export type StreamTransportFn = (req: StreamInferenceRequest) => Promise<string>;

export const AGENT_ROLES_ORDER: readonly AgentRole[] = [
  'planner',
  'researcher',
  'architect',
  'reviewer',
  'synthesizer',
];

export function createSwarmRoster(): RufloAgent[] {
  return [
    new RufloAgent({
      role: 'planner',
      name: 'Planner',
      capabilities: ['decomposition', 'dependency-analysis', 'scope-framing'],
      systemPrompt:
        'You are the Planner agent in Forge the Swarm. Break the user goal into concise, actionable objectives, key risks, and parallel research/architecture tracks. Stay concise and grounded.',
    }),
    new RufloAgent({
      role: 'researcher',
      name: 'Researcher',
      capabilities: ['evidence-gathering', 'knowledge-retrieval', 'tradeoff-analysis'],
      systemPrompt:
        'You are the Researcher agent in Forge the Swarm. Analyze requirements, constraints, and any provided Knowledge Vault notes. Surface concrete edge cases, benchmarks, and factual considerations.',
    }),
    new RufloAgent({
      role: 'architect',
      name: 'Architect',
      capabilities: ['system-design', 'api-contracts', 'resilience-modeling'],
      systemPrompt:
        'You are the Architect agent in Forge the Swarm. Propose a clear system topology, data boundaries, failure recovery paths, and security invariants matching the Planner scope.',
    }),
    new RufloAgent({
      role: 'reviewer',
      name: 'Reviewer',
      capabilities: ['verification', 'security-audit', 'gap-detection'],
      systemPrompt:
        'You are the Reviewer agent in Forge the Swarm. Critically audit the Researcher and Architect outputs together. Flag contradictions, missing edge cases, security boundaries, and concrete verification checks.',
    }),
    new RufloAgent({
      role: 'synthesizer',
      name: 'Synthesizer',
      capabilities: ['executive-synthesis', 'action-plan', 'decision-summary'],
      systemPrompt:
        'You are the Synthesizer agent in Forge the Swarm. Merge the plan, research, architecture, and review into a cohesive, ready-to-execute final deliverable.',
    }),
  ];
}

export function createSwarmDagTasks(maxRetries = 1): Record<AgentRole, RufloTask> {
  return {
    planner: new RufloTask({
      role: 'planner',
      title: '1. Strategic Plan',
      requiredCapabilities: ['decomposition', 'dependency-analysis'],
      dependencies: [],
      maxRetries,
    }),
    researcher: new RufloTask({
      role: 'researcher',
      title: '2A. Research & Context',
      requiredCapabilities: ['evidence-gathering', 'knowledge-retrieval'],
      dependencies: ['planner'],
      maxRetries,
    }),
    architect: new RufloTask({
      role: 'architect',
      title: '2B. System Architecture',
      requiredCapabilities: ['system-design', 'resilience-modeling'],
      dependencies: ['planner'],
      maxRetries,
    }),
    reviewer: new RufloTask({
      role: 'reviewer',
      title: '3. Critical Review',
      requiredCapabilities: ['verification', 'security-audit'],
      dependencies: ['researcher', 'architect'],
      maxRetries,
    }),
    synthesizer: new RufloTask({
      role: 'synthesizer',
      title: '4. Final Synthesis',
      requiredCapabilities: ['executive-synthesis', 'action-plan'],
      dependencies: ['reviewer'],
      maxRetries,
    }),
  };
}

/**
 * Capability-match selection adapted from Ruflo's CoordinationService.
 */
export function selectBestAgentForTask(
  roster: readonly RufloAgent[],
  task: RufloTask
): RufloAgent {
  let bestAgent: RufloAgent | null = null;
  let bestScore = -1;

  for (const agent of roster) {
    if (!agent.canAcceptTask()) continue;
    const score = agent.capabilityScore(task.requiredCapabilities);
    if (score > bestScore || (score === bestScore && agent.role === task.role)) {
      bestScore = score;
      bestAgent = agent;
    }
  }

  if (!bestAgent) {
    throw new Error(`No available Ruflo agent matched task "${task.title}".`);
  }
  return bestAgent;
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function generateRunId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Swarm run cancelled.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Swarm run cancelled.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function buildScriptedDemoText(req: StreamInferenceRequest): string {
  const topic = req.prompt.trim();
  const hasNotes = req.knowledgeSummary.length > 0;
  const noteCallout = hasNotes
    ? 'Local IndexedDB Knowledge Vault notes were retrieved and incorporated into this stage.'
    : 'No matching local Knowledge Vault notes were attached; operating from mission prompt alone.';

  switch (req.role) {
    case 'planner':
      return [
        `[Scripted Offline Demo — Planner]`,
        `Mission: "${topic}"`,
        '',
        'Execution Breakdown:',
        '1. Establish core requirements, offline reliability targets, and user-facing deliverables.',
        '2. Fork parallel tracks: Researcher audits domain constraints & local notes while Architect drafts boundaries and interfaces.',
        '3. Converge into Reviewer for failure-mode and security verification before Synthesizer issues the final blueprint.',
        '',
        `Context Note: ${noteCallout}`,
      ].join('\n');

    case 'researcher':
      return [
        `[Scripted Offline Demo — Researcher (Parallel Branch A)]`,
        `Evaluating domain context for: "${topic}"`,
        '',
        'Key Findings & Constraints:',
        '- Offline-first resilience requires durable client storage (IndexedDB) paired with cached application shell assets.',
        '- Streaming inference must handle partial chunks, explicit cancellation, and bounded retries without leaking credentials.',
        '- Push notification subscriptions should remain opt-in and degrade cleanly to in-app / local notifications when offline.',
        hasNotes ? `\nGrounded Vault Reference:\n${req.knowledgeSummary.slice(0, 320)}...` : '',
      ]
        .filter(Boolean)
        .join('\n');

    case 'architect':
      return [
        `[Scripted Offline Demo — Architect (Parallel Branch B)]`,
        `Designing DAG architecture for: "${topic}"`,
        '',
        'Proposed Architecture:',
        '- Coordination Layer: Browser-side Ruflo Agent/Task entities schedule Planner -> (Researcher || Architect) -> Reviewer -> Synthesizer.',
        '- Proxy Boundary: Single-origin Express streaming proxy (/api/chat, /api/models) enforces payload limits, rate limits, and custom-origin allowlists.',
        '- PWA Runtime: Custom Workbox Service Worker caches static assets and handles Web Push / notificationclick events.',
      ].join('\n');

    case 'reviewer':
      return [
        `[Scripted Offline Demo — Reviewer]`,
        'Cross-checking Researcher findings against Architect blueprint:',
        '',
        'Audit Checklist:',
        '- Pass: Parallel branches converged cleanly with consistent state ownership.',
        '- Guardrail: Verify API keys are excluded from workspace exports and opt-in localStorage saving is clearly disclosed.',
        '- Guardrail: Verify offline prompts queue cleanly in IndexedDB when using cloud providers without network access.',
        '- Verification: Run automated unit tests for DAG ordering, SSE parsing, retries, and cancellation.',
      ].join('\n');

    case 'synthesizer':
      return [
        `[Scripted Offline Demo — Synthesizer]`,
        `Final Execution Brief for: "${topic}"`,
        '',
        'Summary Deliverable:',
        '1. Scope & Topology: All five specialized agents completed dependency-ordered analysis with parallel research and architecture.',
        '2. Immediate Next Steps:',
        '   - Store domain references in the local Knowledge Vault for automatic keyword-grounded runs.',
        '   - Switch from Offline Demo to OpenRouter, Groq, Cohere, or an approved Custom API endpoint in Provider Settings for live AI inference.',
        '   - Enable Push Notifications in the Offline & Push tab to receive completion alerts in the background.',
        '',
        '(Note: This output was generated locally by Forge the Swarm Scripted Demo mode—not live remote AI inference.)',
      ].join('\n');
  }
}

export async function demoStreamTransport(req: StreamInferenceRequest): Promise<string> {
  const fullText = buildScriptedDemoText(req);
  const tokens = fullText.split(/(\s+)/);
  let assembled = '';
  for (let i = 0; i < tokens.length; i += 3) {
    if (req.signal.aborted) {
      throw new DOMException('Swarm run cancelled.', 'AbortError');
    }
    const piece = tokens.slice(i, i + 3).join('');
    assembled += piece;
    req.onDelta(piece);
    await sleepAbortable(18, req.signal);
  }
  return assembled;
}

export async function httpStreamTransport(req: StreamInferenceRequest): Promise<string> {
  if (req.provider === 'demo') {
    return demoStreamTransport(req);
  }

  // Client timeout 125s (server enforces 120s)
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 125_000);
  const onParentAbort = () => timeoutController.abort();
  req.signal.addEventListener('abort', onParentAbort, { once: true });

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ForgeTheSwarm',
      },
      body: JSON.stringify({
        provider: req.provider,
        apiKey: req.apiKey || undefined,
        model: req.model,
        baseUrl: req.provider === 'custom' ? req.baseUrl : undefined,
        serverAccessToken: req.serverAccessToken || undefined,
        messages: req.messages,
        max_tokens: req.maxTokens,
      }),
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      let errMsg = `Provider request failed (${response.status}).`;
      try {
        const body = (await response.json()) as { error?: string };
        if (body?.error) errMsg = body.error;
      } catch {
        // Keep generic message
      }
      throw new Error(errMsg);
    }

    if (!response.body) {
      throw new Error('Provider returned an empty stream body.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new IncrementalSseParser();
    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      const events = parser.pushChunk(chunk);
      for (const ev of events) {
        if (ev.error) {
          throw new Error(ev.error);
        }
        if (ev.textDelta) {
          fullText += ev.textDelta;
          req.onDelta(ev.textDelta);
        }
      }
    }

    const tail = parser.flush();
    for (const ev of tail) {
      if (ev.error) throw new Error(ev.error);
      if (ev.textDelta) {
        fullText += ev.textDelta;
        req.onDelta(ev.textDelta);
      }
    }

    if (!fullText.trim()) {
      throw new Error('Stream ended before any model text was received.');
    }

    if (!parser.isFinishedCleanly) {
      throw new Error('Response stream was truncated before completion.');
    }

    return fullText;
  } catch (err) {
    if (req.signal.aborted) {
      throw new DOMException('Swarm run cancelled.', 'AbortError');
    }
    if (timeoutController.signal.aborted) {
      throw new Error('Request timed out after 125 seconds.');
    }
    throw err instanceof Error ? err : new Error('Unexpected inference stream error.');
  } finally {
    clearTimeout(timeoutId);
    req.signal.removeEventListener('abort', onParentAbort);
  }
}

export interface RunSwarmOptions {
  prompt: string;
  provider: ProviderId;
  providerSettings: ProviderSettings;
  notes: readonly KnowledgeNote[];
  useKnowledge: boolean;
  signal: AbortSignal;
  maxRetries?: number;
  maxTokens?: number;
  transport?: StreamTransportFn;
  onUpdate: (run: SwarmRunRecord) => void;
}

function buildMessagesForRole(
  agent: RufloAgent,
  prompt: string,
  knowledgeSummary: string,
  upstream: Partial<Record<AgentRole, string>>
): ChatMessage[] {
  const contextSections: string[] = [`Primary User Mission:\n${prompt}`];

  if (knowledgeSummary) {
    contextSections.push(knowledgeSummary);
  }

  if (upstream.planner) {
    contextSections.push(`Planner Output:\n${upstream.planner}`);
  }
  if (upstream.researcher) {
    contextSections.push(`Researcher Output:\n${upstream.researcher}`);
  }
  if (upstream.architect) {
    contextSections.push(`Architect Output:\n${upstream.architect}`);
  }
  if (upstream.reviewer) {
    contextSections.push(`Reviewer Audit:\n${upstream.reviewer}`);
  }

  return [
    { role: 'system', content: agent.systemPrompt },
    { role: 'user', content: contextSections.join('\n\n---\n\n') },
  ];
}

function snapshotTasks(
  tasks: Record<AgentRole, RufloTask>,
  agentsByRole: Record<AgentRole, RufloAgent>
): Record<AgentRole, AgentTaskRecord> {
  const out = {} as Record<AgentRole, AgentTaskRecord>;
  for (const role of AGENT_ROLES_ORDER) {
    const t = tasks[role];
    const a = agentsByRole[role];
    out[role] = {
      id: t.id,
      role,
      title: t.title,
      agentName: a.name,
      capabilities: [...a.capabilities],
      dependencies: [...t.dependencies],
      status: t.status,
      output: t.output,
      error: t.error,
      retries: t.retries,
      maxRetries: t.maxRetries,
      startedAt: t.startedAt,
      completedAt: t.completedAt,
      durationMs:
        t.startedAt && t.completedAt ? Math.max(1, t.completedAt - t.startedAt) : undefined,
      tokenEstimate: estimateTokens(t.output),
    };
  }
  return out;
}

export function createIdleRunTemplate(
  provider: ProviderId,
  model: string
): SwarmRunRecord {
  const roster = createSwarmRoster();
  const tasks = createSwarmDagTasks(1);
  const byRole = Object.fromEntries(roster.map((a) => [a.role, a])) as Record<
    AgentRole,
    RufloAgent
  >;
  return {
    id: 'idle-preview',
    prompt: '',
    provider,
    model,
    tierLabel: getPresetTierLabel(provider, model),
    status: 'completed',
    createdAt: Date.now(),
    attachedNoteIds: [],
    attachedNoteTitles: [],
    tasks: snapshotTasks(tasks, byRole),
    totalCalls: 0,
  };
}

/**
 * Executes the five-agent Ruflo DAG:
 * Planner -> (Researcher || Architect) -> Reviewer -> Synthesizer
 */
export async function executeSwarmDag(options: RunSwarmOptions): Promise<SwarmRunRecord> {
  const {
    prompt,
    provider,
    providerSettings,
    notes,
    useKnowledge,
    signal,
    maxRetries = 1,
    maxTokens = 1024,
    transport = httpStreamTransport,
    onUpdate,
  } = options;

  const roster = createSwarmRoster();
  const tasks = createSwarmDagTasks(maxRetries);
  const agentsByRole = Object.fromEntries(roster.map((a) => [a.role, a])) as Record<
    AgentRole,
    RufloAgent
  >;

  const scoredNotes = useKnowledge ? retrieveRelevantNotes(prompt, notes, 4) : [];
  const knowledgeSummary = formatNotesForPrompt(scoredNotes);

  const runId = generateRunId();
  const createdAt = Date.now();
  let totalCalls = 0;
  const maxTotalCalls = 10;

  const completedRoles = new Set<AgentRole>();
  const upstreamOutputs: Partial<Record<AgentRole, string>> = {};

  const emit = (
    status: SwarmRunRecord['status'],
    errorSummary?: string
  ): SwarmRunRecord => {
    const record: SwarmRunRecord = {
      id: runId,
      prompt,
      provider,
      model: providerSettings.model,
      tierLabel: getPresetTierLabel(provider, providerSettings.model),
      status,
      createdAt,
      completedAt: status === 'running' ? undefined : Date.now(),
      attachedNoteIds: scoredNotes.map((s) => s.note.id),
      attachedNoteTitles: scoredNotes.map((s) => s.note.title),
      tasks: snapshotTasks(tasks, agentsByRole),
      totalCalls,
      errorSummary,
    };
    onUpdate(record);
    return record;
  };

  emit('running');

  const runSingleTask = async (role: AgentRole): Promise<void> => {
    const task = tasks[role];
    if (!task.dependenciesSatisfied(completedRoles)) {
      throw new Error(`Dependencies not satisfied for ${task.title}.`);
    }
    task.markReady();

    while (true) {
      if (signal.aborted) {
        task.cancel();
        throw new DOMException('Swarm run cancelled.', 'AbortError');
      }

      if (totalCalls >= maxTotalCalls) {
        const msg = 'Maximum workflow call budget (10 calls) reached.';
        task.fail(msg);
        throw new Error(msg);
      }

      const assignedAgent = selectBestAgentForTask(roster, task);
      assignedAgent.assignTask(task.id);
      task.start();
      totalCalls += 1;
      emit('running');

      const messages = buildMessagesForRole(
        assignedAgent,
        prompt,
        knowledgeSummary,
        upstreamOutputs
      );

      try {
        const output = await transport({
          provider,
          model: providerSettings.model,
          apiKey: providerSettings.apiKey,
          baseUrl: providerSettings.baseUrl,
          serverAccessToken: providerSettings.serverAccessToken,
          messages,
          role,
          prompt,
          knowledgeSummary,
          upstreamOutputs: { ...upstreamOutputs },
          maxTokens: Math.min(4096, Math.max(128, maxTokens)),
          signal,
          onDelta: (delta) => {
            task.appendOutput(delta);
            emit('running');
          },
        });

        task.complete(output);
        assignedAgent.completeTask();
        completedRoles.add(role);
        upstreamOutputs[role] = output;
        emit('running');
        return;
      } catch (err) {
        assignedAgent.failTask();

        if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          task.cancel();
          throw new DOMException('Swarm run cancelled.', 'AbortError');
        }

        const reason = err instanceof Error ? err.message : 'Agent execution failed.';

        // Do not retry deterministic auth / bad-request errors
        const isAuthOrConfigError =
          /401|403|unauthorized|invalid api key|missing api key|not approved|allowlist/i.test(
            reason
          );

        if (!isAuthOrConfigError && task.prepareRetry(reason)) {
          assignedAgent.reset();
          emit('running');
          await sleepAbortable(350, signal);
          continue;
        }

        task.fail(reason);
        emit('running');
        throw new Error(reason);
      }
    }
  };

  try {
    // Stage 1: Planner
    await runSingleTask('planner');

    // Stage 2: Parallel Researcher + Architect
    await Promise.all([runSingleTask('researcher'), runSingleTask('architect')]);

    // Stage 3: Reviewer
    await runSingleTask('reviewer');

    // Stage 4: Synthesizer
    await runSingleTask('synthesizer');

    return emit('completed');
  } catch (err) {
    if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      for (const role of AGENT_ROLES_ORDER) {
        tasks[role].cancel();
      }
      return emit('cancelled', 'Workflow cancelled by user.');
    }

    const message = err instanceof Error ? err.message : 'Swarm workflow failed.';
    for (const role of AGENT_ROLES_ORDER) {
      if (tasks[role].status === 'pending' || tasks[role].status === 'ready') {
        tasks[role].cancel();
      }
    }
    return emit('failed', message);
  }
}
