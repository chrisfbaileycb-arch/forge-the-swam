import type { KnowledgeNote } from '../types/swarm';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'have',
  'will', 'should', 'about', 'what', 'when', 'where', 'which', 'how', 'build',
  'make', 'create', 'using', 'into', 'over', 'under', 'only', 'just', 'then',
]);

export function extractKeywords(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return Array.from(new Set(tokens));
}

export interface ScoredNote {
  note: KnowledgeNote;
  score: number;
  matchedTerms: string[];
}

export function retrieveRelevantNotes(
  query: string,
  notes: readonly KnowledgeNote[],
  limit = 4
): ScoredNote[] {
  const queryTerms = extractKeywords(query);
  if (queryTerms.length === 0 || notes.length === 0) {
    return [];
  }

  const scored: ScoredNote[] = [];

  for (const note of notes) {
    const titleLower = note.title.toLowerCase();
    const contentLower = note.content.toLowerCase();
    const keywordSet = new Set(note.keywords.map((k) => k.toLowerCase()));

    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      let termScore = 0;
      if (keywordSet.has(term)) termScore += 4;
      if (titleLower.includes(term)) termScore += 3;
      if (contentLower.includes(term)) termScore += 1.5;

      if (termScore > 0) {
        score += termScore;
        matchedTerms.push(term);
      }
    }

    if (score > 0) {
      scored.push({ note, score, matchedTerms });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
    .slice(0, limit);
}

export interface StarterBrief {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  enableKnowledgeVault?: boolean;
}

export const STARTER_BRIEFS: readonly StarterBrief[] = [
  {
    id: 'system-architecture-security-audit',
    title: 'System Architecture & Security Audit',
    subtitle: 'Map threats, SSRF/auth boundaries, and a hardened deployment plan.',
    prompt:
      'Audit our system architecture and API proxy boundaries. Identify SSRF, auth, and data-leak risks, design a hardened deployment plan, and provide a prioritized security checklist.',
  },
  {
    id: 'local-business-growth-campaign',
    title: 'Local Business Growth & Campaign Plan',
    subtitle: 'Build a multi-channel offer, ad hooks, and intake flow for a local service business.',
    prompt:
      'Design a local customer acquisition campaign and client intake workflow for a regional service business (law firm, restaurant, salon, or studio). Include ad angles, offer framing, and lead-capture steps.',
  },
  {
    id: 'competitive-research-teardown',
    title: 'Competitive Research & Feature Teardown',
    subtitle: 'Compare rival tools, pricing wedges, and technical gaps into a final brief.',
    prompt:
      'Conduct a structured competitive teardown of the top alternatives in our category. Compare core features, pricing tiers, UX friction, and technical gaps, then recommend a differentiated positioning wedge.',
  },
  {
    id: 'knowledge-vault-synthesis-sop',
    title: 'Knowledge Vault Synthesis & SOP Builder',
    subtitle: 'Turn stored IndexedDB vault notes into an actionable standard operating procedure.',
    prompt:
      'Synthesize our stored Knowledge Vault notes into a clear, step-by-step Standard Operating Procedure (SOP). Resolve any conflicting rules, flag missing assumptions, and output an executable checklist.',
    enableKnowledgeVault: true,
  },
];

export const LOCAL_BUSINESS_SEED_NOTE_ID = 'seed-local-business-growth';

export function createDefaultSeedNotes(now = Date.now()): KnowledgeNote[] {
  return [
    {
      id: 'seed-dag-topology',
      title: 'Five-Agent Ruflo DAG Execution Order',
      content:
        'Forge the Swarm schedules five specialized roles using Ruflo Agent and Task entities: Planner defines scope first, Researcher and Architect execute concurrently, Reviewer audits both branches for conflicts and security gaps, and Synthesizer merges the final deliverable.',
      keywords: ['dag', 'ruflo', 'planner', 'researcher', 'architect', 'reviewer', 'synthesizer', 'parallel'],
      createdAt: now - 86_400_000 * 2,
      updatedAt: now - 86_400_000 * 2,
    },
    {
      id: 'seed-pwa-offline',
      title: 'Offline PWA Caching & Local Persistence',
      content:
        'Static shell assets and fonts are cached by the Forge the Swarm Service Worker. Knowledge notes, run history, and queued cloud prompts persist locally in IndexedDB so you can inspect past runs, edit notes, or execute Offline Demo swarms without an internet connection.',
      keywords: ['pwa', 'offline', 'indexeddb', 'cache', 'service-worker', 'queue', 'sync'],
      createdAt: now - 86_400_000,
      updatedAt: now - 86_400_000,
    },
    {
      id: 'seed-provider-security',
      title: 'API Key & Custom Endpoint Security Boundaries',
      content:
        'Provider API keys are forwarded over HTTPS through the single-origin proxy and are never logged or persisted server-side. Saving keys in browser localStorage is opt-in and unencrypted; workspace exports exclude all API keys and deployment access tokens.',
      keywords: ['security', 'api', 'openrouter', 'groq', 'cohere', 'ollama', 'proxy', 'keys'],
      createdAt: now - 3_600_000,
      updatedAt: now - 3_600_000,
    },
    {
      id: LOCAL_BUSINESS_SEED_NOTE_ID,
      title: 'Local Business Growth & Sovereign Intake Playbook',
      content:
        'When planning campaigns or intake workflows for local service businesses (law firms, restaurants, salons, and studios), lead with clear ROI, fast mobile booking, and minimal PII collection. Pair localized search and social hooks with scoped client intake so businesses verify eligibility and prevent no-shows without storing high-risk identity documents.',
      keywords: ['smb', 'marketing', 'campaigns', 'intake', 'local-business', 'sop'],
      createdAt: now - 1_800_000,
      updatedAt: now - 1_800_000,
    },
  ];
}

/**
 * Determines which default seed notes should be inserted into IndexedDB without
 * ever overwriting user-created or edited notes.
 */
export function computeSeedNotesToInsert(
  existingNotes: readonly KnowledgeNote[],
  flags: { v1Seeded: boolean; v2Seeded: boolean },
  now = Date.now()
): KnowledgeNote[] {
  const defaults = createDefaultSeedNotes(now);

  // Fresh, unseeded vault -> seed all 4 starter notes
  if (existingNotes.length === 0 && !flags.v1Seeded && !flags.v2Seeded) {
    return defaults;
  }

  // Existing vault upgrading to v2 -> safely add the 4th seed note if missing
  if (!flags.v2Seeded) {
    const fourthNote = defaults.find((n) => n.id === LOCAL_BUSINESS_SEED_NOTE_ID);
    if (!fourthNote) return [];
    const alreadyPresent = existingNotes.some(
      (n) =>
        n.id === fourthNote.id ||
        n.title.trim().toLowerCase() === fourthNote.title.trim().toLowerCase()
    );
    return alreadyPresent ? [] : [fourthNote];
  }

  return [];
}

export function formatNotesForPrompt(scoredNotes: readonly ScoredNote[]): string {
  if (scoredNotes.length === 0) return '';
  const blocks = scoredNotes.map(
    ({ note, matchedTerms }, idx) =>
      `[Note ${idx + 1}: ${note.title} | matched: ${matchedTerms.join(', ')}]\n${note.content}`
  );
  return `Relevant Local Knowledge Vault Context:\n\n${blocks.join('\n\n')}`;
}
