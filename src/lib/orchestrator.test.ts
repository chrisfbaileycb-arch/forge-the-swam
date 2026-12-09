import test from 'node:test';
import assert from 'node:assert/strict';
import { safeJsonParse } from '../vendor/ruflo/json-security';
import { RufloAgent } from '../vendor/ruflo/agent';
import { RufloTask } from '../vendor/ruflo/task';
import { IncrementalSseParser } from './sse-parser';
import {
  computeSeedNotesToInsert,
  createDefaultSeedNotes,
  LOCAL_BUSINESS_SEED_NOTE_ID,
  retrieveRelevantNotes,
  STARTER_BRIEFS,
} from './knowledge';
import { executeSwarmDag, selectBestAgentForTask } from './orchestrator';
import { buildSanitizedWorkspaceExport, formatRunAsMarkdown } from './export-sanitizer';
import type { AgentRole, KnowledgeNote } from '../types/swarm';

test('safeJsonParse strips prototype pollution keys', () => {
  const malicious = '{"safe":"ok","__proto__":{"polluted":true},"constructor":{"bad":1},"nested":{"prototype":{"x":2},"keep":42}}';
  const parsed = safeJsonParse<Record<string, unknown>>(malicious);
  assert.equal(parsed.safe, 'ok');
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'constructor'), false);
  const nested = parsed.nested as Record<string, unknown>;
  assert.equal(nested.keep, 42);
  assert.equal(Object.prototype.hasOwnProperty.call(nested, 'prototype'), false);
});

test('RufloAgent capability scoring and lifecycle guards work properly', () => {
  const agent = new RufloAgent({
    role: 'architect',
    name: 'Architect',
    capabilities: ['system-design', 'resilience-modeling'],
    systemPrompt: 'Design systems',
  });
  assert.equal(agent.capabilityScore(['system-design', 'resilience-modeling']), 1);
  assert.equal(agent.capabilityScore(['system-design', 'verification']), 0.5);

  const task = new RufloTask({
    role: 'architect',
    title: '2B. Architecture',
    requiredCapabilities: ['system-design'],
    dependencies: ['planner'],
  });
  const selected = selectBestAgentForTask([agent], task);
  assert.equal(selected.id, agent.id);

  agent.assignTask(task.id);
  assert.equal(agent.state, 'busy');
  assert.throws(() => agent.assignTask('second-task'));
  agent.completeTask();
  assert.equal(agent.completedTasks, 1);
  assert.equal(agent.canAcceptTask(), true);
});

test('IncrementalSseParser parses OpenAI-style streaming chunks and [DONE]', () => {
  const parser = new IncrementalSseParser();
  const c1 = parser.pushChunk('data: {"choices":[{"delta":{"content":"Forge "}}]}\n\n');
  const c2 = parser.pushChunk('data: {"choices":[{"delta":{"content":"the Swarm"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  assert.equal(c1[0].textDelta, 'Forge ');
  assert.equal(c2[0].textDelta, 'the Swarm');
  assert.equal(c2[1].done, true);
  assert.equal(parser.isFinishedCleanly, true);
});

test('IncrementalSseParser parses native Cohere v2 events', () => {
  const parser = new IncrementalSseParser();
  const events = parser.pushChunk(
    'event: content-delta\ndata: {"type":"content-delta","delta":{"message":{"content":{"text":"Hello Cohere"}}}}\n\n' +
    'event: message-end\ndata: {"type":"message-end"}\n\n'
  );
  assert.equal(events[0].textDelta, 'Hello Cohere');
  assert.equal(events[1].done, true);
  assert.equal(parser.isFinishedCleanly, true);
});

test('retrieveRelevantNotes ranks notes by keyword and title relevance', () => {
  const notes: KnowledgeNote[] = [
    {
      id: 'n1',
      title: 'Offline PWA Caching',
      content: 'Use Workbox precaching and IndexedDB for offline persistence.',
      keywords: ['pwa', 'workbox', 'offline'],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'n2',
      title: 'CSS Typography',
      content: 'Bricolage Grotesque pairs well with Plus Jakarta Sans.',
      keywords: ['fonts', 'typography'],
      createdAt: 2,
      updatedAt: 2,
    },
  ];
  const matches = retrieveRelevantNotes('How do we configure offline PWA caching?', notes);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].note.id, 'n1');
  assert.ok(matches[0].score > 5);
});

test('executeSwarmDag executes 5 agents in DAG order with parallel middle tier', async () => {
  const startOrder: AgentRole[] = [];
  const finishOrder: AgentRole[] = [];
  let concurrentPeak = 0;
  let active = 0;

  const controller = new AbortController();
  const run = await executeSwarmDag({
    prompt: 'Design an offline-first PWA architecture',
    provider: 'demo',
    providerSettings: { apiKey: '', persistKey: false, model: 'forge-swarm/scripted-dag-v1' },
    notes: [],
    useKnowledge: false,
    signal: controller.signal,
    onUpdate: () => {},
    transport: async (req) => {
      startOrder.push(req.role);
      active += 1;
      concurrentPeak = Math.max(concurrentPeak, active);
      await new Promise((r) => setTimeout(r, 15));
      const out = `Output from ${req.role}`;
      req.onDelta(out);
      active -= 1;
      finishOrder.push(req.role);
      return out;
    },
  });

  assert.equal(run.status, 'completed');
  assert.equal(run.totalCalls, 5);
  assert.equal(startOrder[0], 'planner');
  assert.equal(concurrentPeak, 2, 'Researcher and Architect should execute concurrently');
  assert.equal(finishOrder[finishOrder.length - 2], 'reviewer');
  assert.equal(finishOrder[finishOrder.length - 1], 'synthesizer');
});

test('executeSwarmDag recovers via bounded retry on transient failure', async () => {
  let researcherAttempts = 0;
  const controller = new AbortController();

  const run = await executeSwarmDag({
    prompt: 'Test retry resilience',
    provider: 'demo',
    providerSettings: { apiKey: '', persistKey: false, model: 'forge-swarm/scripted-dag-v1' },
    notes: [],
    useKnowledge: false,
    signal: controller.signal,
    maxRetries: 1,
    onUpdate: () => {},
    transport: async (req) => {
      if (req.role === 'researcher') {
        researcherAttempts += 1;
        if (researcherAttempts === 1) {
          throw new Error('Transient 502 upstream timeout');
        }
      }
      const out = `Recovered ${req.role}`;
      req.onDelta(out);
      return out;
    },
  });

  assert.equal(run.status, 'completed');
  assert.equal(researcherAttempts, 2);
  assert.equal(run.tasks.researcher.retries, 1);
  assert.equal(run.totalCalls, 6);
});

test('executeSwarmDag supports AbortController cancellation', async () => {
  const controller = new AbortController();

  const run = await executeSwarmDag({
    prompt: 'Cancel mid-flight',
    provider: 'demo',
    providerSettings: { apiKey: '', persistKey: false, model: 'forge-swarm/scripted-dag-v1' },
    notes: [],
    useKnowledge: false,
    signal: controller.signal,
    onUpdate: () => {},
    transport: async (req) => {
      if (req.role === 'researcher') {
        controller.abort();
        throw new DOMException('Cancelled', 'AbortError');
      }
      return `Done ${req.role}`;
    },
  });

  assert.equal(run.status, 'cancelled');
  assert.equal(run.tasks.planner.status, 'completed');
  assert.equal(run.tasks.synthesizer.status, 'cancelled');
});

test('Workspace export strips secrets and uses Forge the Swarm branding exclusively', async () => {
  const controller = new AbortController();
  const run = await executeSwarmDag({
    prompt: 'Verify sanitized export',
    provider: 'demo',
    providerSettings: { apiKey: 'sk-secret-do-not-export', persistKey: false, model: 'forge-swarm/scripted-dag-v1' },
    notes: [],
    useKnowledge: false,
    signal: controller.signal,
    onUpdate: () => {},
    transport: async (req) => `Clean output for ${req.role}`,
  });

  const payload = buildSanitizedWorkspaceExport([], [run]);
  const serialized = JSON.stringify(payload);
  assert.equal(payload.application, 'Forge the Swarm');
  assert.equal(serialized.includes('sk-secret-do-not-export'), false);
  assert.equal(/free\s*token\s*web/i.test(serialized), false);

  const md = formatRunAsMarkdown(run);
  assert.ok(md.includes('# Forge the Swarm — Run Export'));
  assert.equal(/free\s*token\s*web/i.test(md), false);
});

test('Default Knowledge Vault seeds 4 notes and safely migrates existing v1 vaults without overwriting user notes', () => {
  const defaults = createDefaultSeedNotes(1_000_000_000);
  assert.equal(defaults.length, 4);

  const fourth = defaults.find((n) => n.id === LOCAL_BUSINESS_SEED_NOTE_ID);
  assert.ok(fourth);
  assert.equal(fourth.title, 'Local Business Growth & Sovereign Intake Playbook');
  assert.deepEqual(fourth.keywords, ['smb', 'marketing', 'campaigns', 'intake', 'local-business', 'sop']);

  // Fresh vault gets all 4
  const freshInsert = computeSeedNotesToInsert([], { v1Seeded: false, v2Seeded: false });
  assert.equal(freshInsert.length, 4);

  // Existing v1 vault with 3 seed notes + 1 user note gets ONLY the 4th seed note
  const userNote: KnowledgeNote = {
    id: 'user-custom-note',
    title: 'My Custom Note',
    content: 'Keep this untouched.',
    keywords: ['custom'],
    createdAt: 100,
    updatedAt: 100,
  };
  const v1Vault = [...defaults.slice(0, 3), userNote];
  const migrationInsert = computeSeedNotesToInsert(v1Vault, { v1Seeded: true, v2Seeded: false });
  assert.equal(migrationInsert.length, 1);
  assert.equal(migrationInsert[0].id, LOCAL_BUSINESS_SEED_NOTE_ID);

  // Already v2-seeded vault where user deleted the 4th note should not re-add it
  const afterDelete = computeSeedNotesToInsert(v1Vault, { v1Seeded: true, v2Seeded: true });
  assert.equal(afterDelete.length, 0);
});

test('All 4 starter briefs match relevant notes from the 4 default Knowledge Vault seed notes', () => {
  const defaults = createDefaultSeedNotes();
  assert.equal(STARTER_BRIEFS.length, 4);

  for (const brief of STARTER_BRIEFS) {
    const matches = retrieveRelevantNotes(brief.prompt, defaults, 4);
    assert.ok(matches.length >= 1, `Starter brief "${brief.title}" should match at least 1 seed note`);
  }

  // Card 1 prioritizes Security Boundaries note
  const auditMatches = retrieveRelevantNotes(STARTER_BRIEFS[0].prompt, defaults, 4);
  assert.equal(auditMatches[0].note.id, 'seed-provider-security');

  // Card 2 prioritizes Local Business Growth & Sovereign Intake Playbook
  const smbMatches = retrieveRelevantNotes(STARTER_BRIEFS[1].prompt, defaults, 4);
  assert.equal(smbMatches[0].note.id, LOCAL_BUSINESS_SEED_NOTE_ID);

  // Card 4 flags enableKnowledgeVault = true and matches multiple notes including SOP playbook
  assert.equal(STARTER_BRIEFS[3].enableKnowledgeVault, true);
  const sopMatches = retrieveRelevantNotes(STARTER_BRIEFS[3].prompt, defaults, 4);
  assert.ok(sopMatches.some((m) => m.note.id === LOCAL_BUSINESS_SEED_NOTE_ID));
});
