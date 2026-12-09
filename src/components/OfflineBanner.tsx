import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';

interface OfflineBannerProps {
  isOnline: boolean;
  queuedCount: number;
  onOpenOfflineHub: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  isOnline,
  queuedCount,
  onOpenOfflineHub,
}) => {
  if (isOnline && queuedCount === 0) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Offline mode active — cached workspace, IndexedDB notes, history, and Offline Demo swarms remain available. Cloud runs can be queued.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenOfflineHub}
            className="font-medium underline underline-offset-4 hover:opacity-80 whitespace-nowrap shrink-0"
          >
            View Offline Queue ({queuedCount})
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-sky-500/30 bg-sky-500/10 px-4 py-2 text-xs text-sky-900 dark:text-sky-200"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {queuedCount} queued {queuedCount === 1 ? 'mission is' : 'missions are'} ready to dispatch.
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenOfflineHub}
          className="font-semibold underline underline-offset-4 hover:opacity-80 whitespace-nowrap shrink-0"
        >
          Review Queue
        </button>
      </div>
    </div>
  );
};
