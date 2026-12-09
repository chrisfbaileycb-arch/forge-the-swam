import React from 'react';
import {
  CheckCircle2,
  Circle,
  Loader2,
  AlertTriangle,
  RotateCcw,
  XCircle,
  ArrowDown,
} from 'lucide-react';
import type { AgentRole, AgentTaskRecord, TaskStatus } from '../types/swarm';

interface SwarmDagBoardProps {
  tasks: Record<AgentRole, AgentTaskRecord>;
  selectedRole: AgentRole | 'all';
  onSelectRole: (role: AgentRole | 'all') => void;
}

const STATUS_META: Record<
  TaskStatus,
  { label: string; textClass: string; borderClass: string }
> = {
  pending: {
    label: 'Idle',
    textClass: 'text-slate-500 dark:text-slate-400',
    borderClass: 'border-slate-200 dark:border-slate-800',
  },
  ready: {
    label: 'Queued',
    textClass: 'text-sky-600 dark:text-sky-400',
    borderClass: 'border-sky-500/40',
  },
  running: {
    label: 'Running',
    textClass: 'text-orange-600 dark:text-orange-400',
    borderClass: 'border-orange-500',
  },
  retrying: {
    label: 'Retrying',
    textClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-500',
  },
  completed: {
    label: 'Done',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    borderClass: 'border-emerald-500/50',
  },
  failed: {
    label: 'Failed',
    textClass: 'text-red-600 dark:text-red-400',
    borderClass: 'border-red-500/60',
  },
  cancelled: {
    label: 'Cancelled',
    textClass: 'text-slate-500 dark:text-slate-400',
    borderClass: 'border-slate-300 dark:border-slate-700',
  },
};

function StatusIcon({ status }: { status: TaskStatus }) {
  switch (status) {
    case 'running':
      return <Loader2 className="h-4 w-4 animate-spin text-orange-500" aria-hidden="true" />;
    case 'retrying':
      return <RotateCcw className="h-4 w-4 animate-spin text-amber-500" aria-hidden="true" />;
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />;
    case 'failed':
      return <AlertTriangle className="h-4 w-4 text-red-500" aria-hidden="true" />;
    case 'cancelled':
      return <XCircle className="h-4 w-4 text-slate-400" aria-hidden="true" />;
    default:
      return <Circle className="h-4 w-4 text-slate-400 dark:text-slate-600" aria-hidden="true" />;
  }
}

interface DagNodeCardProps {
  task: AgentTaskRecord;
  selected: boolean;
  onSelect: () => void;
}

const DagNodeCard: React.FC<DagNodeCardProps> = ({ task, selected, onSelect }) => {
  const meta = STATUS_META[task.status];
  const durationText =
    typeof task.durationMs === 'number'
      ? `${(task.durationMs / 1000).toFixed(1)}s`
      : task.status === 'running'
        ? 'Streaming'
        : '—';

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      data-testid={`dag-node-${task.role}`}
      data-status={task.status}
      className={`group flex w-full flex-col justify-between rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${
        selected
          ? 'border-orange-500 bg-orange-500/5 dark:bg-orange-500/10'
          : `${meta.borderClass} bg-white hover:border-slate-300 dark:bg-[#121826] dark:hover:border-slate-700`
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            {task.title}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {task.agentName} · {task.capabilities[0]}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <StatusIcon status={task.status} />
          <span className={`text-xs font-medium ${meta.textClass}`}>{meta.label}</span>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800/80 dark:text-slate-400 font-mono tabular-nums">
        <span>{task.tokenEstimate > 0 ? `~${task.tokenEstimate} tok` : '0 tok'}</span>
        <span>
          {task.retries > 0 ? `Retry ${task.retries}/${task.maxRetries} · ` : ''}
          {durationText}
        </span>
      </div>
    </button>
  );
};

export const SwarmDagBoard: React.FC<SwarmDagBoardProps> = ({
  tasks,
  selectedRole,
  onSelectRole,
}) => {
  return (
    <section aria-label="Five-agent execution graph" className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Ruflo Swarm Graph
          </h2>
          <button
            type="button"
            onClick={() => onSelectRole('all')}
            className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedRole === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                : 'border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/80'
            }`}
          >
            View All 5 Outputs
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Planner fans out to Researcher and Architect in parallel, converging through Reviewer and Synthesizer.
        </p>
      </div>

      <div className="space-y-2.5">
        {/* Tier 1: Planner */}
        <DagNodeCard
          task={tasks.planner}
          selected={selectedRole === 'planner'}
          onSelect={() => onSelectRole('planner')}
        />

        {/* Connector */}
        <div className="flex items-center justify-center gap-3 text-xs text-slate-400 dark:text-slate-500" aria-hidden="true">
          <ArrowDown className="h-3.5 w-3.5" />
          <span>Parallel execution</span>
          <ArrowDown className="h-3.5 w-3.5" />
        </div>

        {/* Tier 2: Researcher + Architect in parallel */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <DagNodeCard
            task={tasks.researcher}
            selected={selectedRole === 'researcher'}
            onSelect={() => onSelectRole('researcher')}
          />
          <DagNodeCard
            task={tasks.architect}
            selected={selectedRole === 'architect'}
            onSelect={() => onSelectRole('architect')}
          />
        </div>

        {/* Connector */}
        <div className="flex items-center justify-center gap-2 text-xs text-slate-400 dark:text-slate-500" aria-hidden="true">
          <ArrowDown className="h-3.5 w-3.5" />
          <span>Converge for audit</span>
        </div>

        {/* Tier 3: Reviewer */}
        <DagNodeCard
          task={tasks.reviewer}
          selected={selectedRole === 'reviewer'}
          onSelect={() => onSelectRole('reviewer')}
        />

        {/* Connector */}
        <div className="flex items-center justify-center text-slate-400 dark:text-slate-500" aria-hidden="true">
          <ArrowDown className="h-3.5 w-3.5" />
        </div>

        {/* Tier 4: Synthesizer */}
        <DagNodeCard
          task={tasks.synthesizer}
          selected={selectedRole === 'synthesizer'}
          onSelect={() => onSelectRole('synthesizer')}
        />
      </div>
    </section>
  );
};
