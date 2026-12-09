import type { KnowledgeNote, SwarmRunRecord } from '../types/swarm';

export interface SanitizedWorkspaceExport {
  application: 'Forge the Swarm';
  exportedAt: string;
  schemaVersion: 1;
  notice: string;
  notes: KnowledgeNote[];
  runs: SwarmRunRecord[];
}

const SENSITIVE_KEY_PATTERN = /(apiKey|api_key|serverAccessToken|accessToken|authorization|bearer)/i;

function deepStripSensitiveFields(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(deepStripSensitiveFields);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) continue;
    out[k] = deepStripSensitiveFields(v);
  }
  return out;
}

export function buildSanitizedWorkspaceExport(
  notes: readonly KnowledgeNote[],
  runs: readonly SwarmRunRecord[]
): SanitizedWorkspaceExport {
  return {
    application: 'Forge the Swarm',
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    notice: 'Exported from Forge the Swarm. Provider API keys and server access tokens are excluded.',
    notes: deepStripSensitiveFields(notes) as KnowledgeNote[],
    runs: deepStripSensitiveFields(runs) as SwarmRunRecord[],
  };
}

export function formatRunAsMarkdown(run: SwarmRunRecord): string {
  const order = ['planner', 'researcher', 'architect', 'reviewer', 'synthesizer'] as const;
  const lines: string[] = [
    `# Forge the Swarm — Run Export`,
    '',
    `- **Run ID:** ${run.id}`,
    `- **Created:** ${new Date(run.createdAt).toISOString()}`,
    `- **Provider:** ${run.provider}`,
    `- **Model:** ${run.model} (${run.tierLabel})`,
    `- **Status:** ${run.status}`,
    `- **Prompt:** ${run.prompt}`,
    '',
  ];

  if (run.attachedNoteTitles.length > 0) {
    lines.push(`- **Grounded Knowledge Notes:** ${run.attachedNoteTitles.join(', ')}`, '');
  }

  for (const role of order) {
    const task = run.tasks[role];
    lines.push(`## ${task.title} (${task.agentName})`);
    lines.push(`Status: ${task.status} | Retries: ${task.retries}/${task.maxRetries}`);
    lines.push('');
    lines.push(task.output || (task.error ? `Error: ${task.error}` : '_No output recorded._'));
    lines.push('');
  }

  return lines.join('\n');
}
