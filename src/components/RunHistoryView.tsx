import React, { useMemo, useState } from 'react';
import { Download, Trash2, RotateCw, Search, Eye } from 'lucide-react';
import type { KnowledgeNote, SwarmRunRecord } from '../types/swarm';
import { buildSanitizedWorkspaceExport, formatRunAsMarkdown } from '../lib/export-sanitizer';

interface RunHistoryViewProps {
  runs: SwarmRunRecord[];
  notes: KnowledgeNote[];
  onInspectRun: (run: SwarmRunRecord) => void;
  onRerunPrompt: (prompt: string) => void;
  onDeleteRun: (id: string) => Promise<void>;
}

export const RunHistoryView: React.FC<RunHistoryViewProps> = ({
  runs,
  notes,
  onInspectRun,
  onRerunPrompt,
  onDeleteRun,
}) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter(
      (r) =>
        r.prompt.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q) ||
        r.model.toLowerCase().includes(q)
    );
  }, [runs, search]);

  const handleExportWorkspaceJson = () => {
    const payload = buildSanitizedWorkspaceExport(notes, runs);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forge-the-swarm-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportRunMarkdown = (run: SwarmRunRecord) => {
    const md = formatRunAsMarkdown(run);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forge-the-swarm-${run.id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            Swarm Run History
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Completed, cancelled, and failed DAG runs saved locally in IndexedDB. Exports automatically strip all API keys and access tokens.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportWorkspaceJson}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-[#121826] dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export Workspace JSON
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="history-search" className="sr-only">
            Search run history
          </label>
          <input
            id="history-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter runs by prompt, provider, or model..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-orange-500 focus:outline-none dark:border-slate-700 dark:bg-[#121826] dark:text-slate-100"
          />
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          {filtered.length} recorded {filtered.length === 1 ? 'run' : 'runs'}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#121826]">
          <p className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
            {runs.length === 0 ? 'No swarm runs recorded yet' : 'No runs match your filter'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {runs.length === 0
              ? 'Execute a five-agent workflow in the Workspace tab and it will be archived automatically in IndexedDB.'
              : 'Try a different keyword or clear the search input.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#121826]">
          {filtered.map((run) => {
            const statusTextClass =
              run.status === 'completed'
                ? 'text-emerald-600 dark:text-emerald-400'
                : run.status === 'failed'
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-500 dark:text-slate-400';

            const totalDurationSec =
              run.completedAt && run.createdAt
                ? `${Math.max(0.1, (run.completedAt - run.createdAt) / 1000).toFixed(1)}s`
                : '—';

            return (
              <article
                key={run.id}
                className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                    {run.prompt}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span className={`font-sans font-semibold capitalize ${statusTextClass}`}>
                      {run.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{run.provider}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[220px]">{run.model}</span>
                    <span aria-hidden="true">·</span>
                    <span>{run.totalCalls} calls</span>
                    <span aria-hidden="true">·</span>
                    <span>{totalDurationSec}</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(run.createdAt).toLocaleString()}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onInspectRun(run)}
                    aria-label={`Inspect run "${run.prompt.slice(0, 32)}"`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Inspect
                  </button>
                  <button
                    type="button"
                    onClick={() => onRerunPrompt(run.prompt)}
                    aria-label={`Load prompt "${run.prompt.slice(0, 32)}" into workspace`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reuse
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportRunMarkdown(run)}
                    aria-label={`Export run "${run.prompt.slice(0, 32)}" as Markdown`}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    MD
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteRun(run.id)}
                    aria-label={`Delete run "${run.prompt.slice(0, 32)}"`}
                    className="flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-300 text-slate-500 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
