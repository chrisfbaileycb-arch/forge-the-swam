import React, { useState } from 'react';
import { Copy, Check, Download, AlertCircle, BookOpen } from 'lucide-react';
import type { AgentRole, SwarmRunRecord } from '../types/swarm';
import { AGENT_ROLES_ORDER } from '../lib/orchestrator';
import { formatRunAsMarkdown } from '../lib/export-sanitizer';

interface AgentOutputPanelProps {
  run: SwarmRunRecord;
  selectedRole: AgentRole | 'all';
  onOpenSettings: () => void;
}

export const AgentOutputPanel: React.FC<AgentOutputPanelProps> = ({
  run,
  selectedRole,
  onOpenSettings,
}) => {
  const [copied, setCopied] = useState(false);

  const visibleRoles: AgentRole[] =
    selectedRole === 'all' ? [...AGENT_ROLES_ORDER] : [selectedRole];

  const combinedText = visibleRoles
    .map((role) => {
      const t = run.tasks[role];
      return `=== ${t.title} (${t.agentName}) ===\n${t.output || (t.error ? `Error: ${t.error}` : 'Pending...')}`;
    })
    .join('\n\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadMarkdown = () => {
    const md = formatRunAsMarkdown(run);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forge-the-swarm-${run.id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasAnyOutput = visibleRoles.some(
    (role) => run.tasks[role].output.length > 0 || Boolean(run.tasks[role].error)
  );

  return (
    <section
      aria-label="Agent output stream"
      className="flex h-full flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#121826]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            {selectedRole === 'all'
              ? 'Consolidated Swarm Transcript'
              : `${run.tasks[selectedRole].title}`}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{run.provider === 'demo' ? 'Offline Demo (Scripted)' : run.provider}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{run.model}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{run.totalCalls} calls</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!hasAnyOutput}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            disabled={!hasAnyOutput || run.id === 'idle-preview'}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export MD
          </button>
        </div>
      </div>

      {run.attachedNoteTitles.length > 0 && (
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-hidden="true" />
          <span className="truncate">
            Grounded with Knowledge Vault notes: {run.attachedNoteTitles.join(' · ')}
          </span>
        </div>
      )}

      {run.errorSummary && (
        <div
          role="alert"
          className="mx-5 mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Workflow interrupted</div>
              <p className="mt-0.5 leading-relaxed">{run.errorSummary}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 whitespace-nowrap shrink-0"
          >
            Provider Settings
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-5">
        {!hasAnyOutput ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
            <p className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
              Ready to orchestrate your five-agent swarm
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Enter a mission brief above and choose Run Swarm. In Offline Demo mode, all five agents stream locally without a network connection or API key.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {visibleRoles.map((role) => {
              const task = run.tasks[role];
              return (
                <article
                  key={role}
                  className="border-b border-slate-100 pb-6 last:border-b-0 last:pb-0 dark:border-slate-800/80"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {task.title}
                    </h3>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>{task.agentName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{task.status}</span>
                      {typeof task.durationMs === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{(task.durationMs / 1000).toFixed(1)}s</span>
                        </>
                      )}
                    </div>
                  </div>

                  {task.error ? (
                    <p className="mt-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                      {task.error}
                    </p>
                  ) : task.output ? (
                    <pre className="mt-3 whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                      {task.output}
                    </pre>
                  ) : (
                    <p className="mt-2.5 text-xs text-slate-400 dark:text-slate-500">
                      Waiting for upstream dependencies to complete...
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
