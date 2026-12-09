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

export function formatNotesForPrompt(scoredNotes: readonly ScoredNote[]): string {
  if (scoredNotes.length === 0) return '';
  const blocks = scoredNotes.map(
    ({ note, matchedTerms }, idx) =>
      `[Note ${idx + 1}: ${note.title} | matched: ${matchedTerms.join(', ')}]\n${note.content}`
  );
  return `Relevant Local Knowledge Vault Context:\n\n${blocks.join('\n\n')}`;
}
