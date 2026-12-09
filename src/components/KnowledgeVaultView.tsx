import React, { useMemo, useState } from 'react';
import { Plus, Search, Trash2, Edit3, X, Check } from 'lucide-react';
import type { KnowledgeNote } from '../types/swarm';
import { extractKeywords, retrieveRelevantNotes } from '../lib/knowledge';

interface KnowledgeVaultViewProps {
  notes: KnowledgeNote[];
  currentPrompt: string;
  onSaveNote: (note: KnowledgeNote) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
}

export const KnowledgeVaultView: React.FC<KnowledgeVaultViewProps> = ({
  notes,
  currentPrompt,
  onSaveNote,
  onDeleteNote,
}) => {
  const [search, setSearch] = useState('');
  const [editingNote, setEditingNote] = useState<KnowledgeNote | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const promptMatches = useMemo(() => {
    const scored = retrieveRelevantNotes(currentPrompt, notes, 10);
    return new Map(scored.map((s) => [s.note.id, s]));
  }, [currentPrompt, notes]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [notes, search]);

  const openCreate = () => {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setKeywordsInput('');
    setFormError(null);
    setShowEditor(true);
  };

  const openEdit = (note: KnowledgeNote) => {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setKeywordsInput(note.keywords.join(', '));
    setFormError(null);
    setShowEditor(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) {
      setFormError('Both a title and note body are required.');
      return;
    }

    const explicitKeywords = keywordsInput
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    const derived =
      explicitKeywords.length > 0
        ? explicitKeywords
        : extractKeywords(`${cleanTitle} ${cleanContent}`).slice(0, 8);

    const now = Date.now();
    const record: KnowledgeNote = {
      id:
        editingNote?.id ??
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `note-${now}`),
      title: cleanTitle,
      content: cleanContent,
      keywords: Array.from(new Set(derived)),
      createdAt: editingNote?.createdAt ?? now,
      updatedAt: now,
    };

    await onSaveNote(record);
    setShowEditor(false);
    setEditingNote(null);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Knowledge Vault
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Stored locally in IndexedDB for instant offline access and automatic keyword grounding during swarm runs.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-500 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Note
        </button>
      </div>

      {/* Search Bar & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="knowledge-search" className="sr-only">
            Search Knowledge Vault notes
          </label>
          <input
            id="knowledge-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by title, keyword, or content..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-[#121826] dark:text-slate-100"
          />
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          {filteredNotes.length} of {notes.length} notes · IndexedDB local
        </div>
      </div>

      {/* Create / Edit Form */}
      {showEditor && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-orange-500/40 bg-white p-5 dark:bg-[#121826]"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              {editingNote ? 'Edit Knowledge Note' : 'Create Knowledge Note'}
            </h2>
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              aria-label="Close note editor"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="note-title-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Title
              </label>
              <input
                id="note-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Service Worker Cache Policy"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="note-content-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Reference Content
              </label>
              <textarea
                id="note-content-input"
                rows={4}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write specifications, architecture constraints, or domain facts..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="note-keywords-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Keywords (comma-separated, auto-extracted if left blank)
              </label>
              <input
                id="note-keywords-input"
                type="text"
                value={keywordsInput}
                onChange={(e) => setKeywordsInput(e.target.value)}
                placeholder="pwa, offline, caching, security"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            {formError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-500"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Save Note
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Notes Grid */}
      {filteredNotes.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#121826]">
          <p className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
            {notes.length === 0 ? 'Your Knowledge Vault is empty' : 'No matching notes found'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {notes.length === 0
              ? 'Add notes so Forge the Swarm can retrieve domain context automatically—even offline.'
              : 'Try clearing your search filter or creating a new reference note.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredNotes.map((note) => {
            const match = promptMatches.get(note.id);
            return (
              <article
                key={note.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#121826]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {note.title}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(note)}
                        aria-label={`Edit note "${note.title}"`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                      >
                        <Edit3 className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteNote(note.id)}
                        aria-label={`Delete note "${note.title}"`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/10 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {note.content}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                  <span className="font-mono truncate">
                    {note.keywords.join(' · ') || 'No keywords'}
                  </span>
                  {match ? (
                    <span className="font-medium text-orange-600 dark:text-orange-400 whitespace-nowrap shrink-0">
                      Matches active prompt
                    </span>
                  ) : (
                    <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                      {new Date(note.updatedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
