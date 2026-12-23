import React, { useState } from 'react';
import { ArrowDown, ArrowUp, GitCommitHorizontal, X } from 'lucide-react';
import { GitCommit } from '../git/types';
import { InteractiveRebaseItem, RebaseAction } from '../git/engine';

interface InteractiveRebaseModalProps {
  baseCommit: GitCommit;
  commits: GitCommit[]; // oldest -> newest
  branchLabel: string;
  onExecute: (plan: InteractiveRebaseItem[]) => void;
  onClose: () => void;
}

const ACTIONS: Array<{ value: RebaseAction; label: string; tone: string }> = [
  { value: 'pick', label: 'Pick', tone: 'text-teal-600 dark:text-teal-400' },
  { value: 'reword', label: 'Reword', tone: 'text-sky-600 dark:text-sky-400' },
  { value: 'squash', label: 'Squash', tone: 'text-amber-600 dark:text-amber-400' },
  { value: 'fixup', label: 'Fixup', tone: 'text-indigo-600 dark:text-indigo-400' },
  { value: 'drop', label: 'Drop', tone: 'text-rose-600 dark:text-rose-400' },
];

export const InteractiveRebaseModal: React.FC<InteractiveRebaseModalProps> = ({
  baseCommit,
  commits,
  branchLabel,
  onExecute,
  onClose,
}) => {
  const [items, setItems] = useState<InteractiveRebaseItem[]>(() =>
    commits.map((c) => ({
      commitId: c.id,
      action: 'pick',
      summary: c.summary,
      body: c.body,
    }))
  );

  const commitMap = new Map(commits.map((c) => [c.id, c]));

  const updateItem = (idx: number, patch: Partial<InteractiveRebaseItem>) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, ...patch } : it))
    );
  };

  const moveItem = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      // First item cannot be squash/fixup if nothing precedes it
      if (copy[0] && (copy[0].action === 'squash' || copy[0].action === 'fixup')) {
        copy[0] = { ...copy[0], action: 'pick' };
      }
      return copy;
    });
  };

  const keptCount = items.filter((i) => i.action !== 'drop').length;
  const droppedCount = items.filter((i) => i.action === 'drop').length;
  const squashedCount = items.filter((i) => i.action === 'squash' || i.action === 'fixup').length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[84vh] flex flex-col rounded-xl bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden text-[var(--text-primary)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-mono text-teal-600 dark:text-teal-400">
              <GitCommitHorizontal className="w-4 h-4 shrink-0" />
              <span>Interactive Rebase · {branchLabel}</span>
            </div>
            <h2 className="text-sm font-semibold mt-1 truncate">
              Replaying {commits.length} child commit{commits.length === 1 ? '' : 's'} onto{' '}
              <span className="font-mono text-teal-600 dark:text-teal-400">{baseCommit.shortId}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Interactive Rebase"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Commit Order List (oldest at top -> newest at bottom, matching git rebase -i) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1 pb-1">
            <span>Commits are applied top-to-bottom onto base {baseCommit.shortId}</span>
            <span className="font-mono tabular-nums">
              {keptCount} kept · {squashedCount} squash/fixup · {droppedCount} drop
            </span>
          </div>

          {items.map((item, idx) => {
            const orig = commitMap.get(item.commitId);
            const isDropped = item.action === 'drop';
            const canSquash = idx > 0 && items.slice(0, idx).some((p) => p.action !== 'drop');

            return (
              <div
                key={item.commitId}
                className={`rounded-lg border p-3 transition-colors ${
                  isDropped
                    ? 'border-rose-500/35 bg-rose-500/5 opacity-70'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {/* Reorder Controls */}
                  <div className="flex flex-col gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                      title="Move earlier"
                      className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => moveItem(idx, 1)}
                      title="Move later"
                      className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-25"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Action Select */}
                  <select
                    value={item.action}
                    onChange={(e) => updateItem(idx, { action: e.target.value as RebaseAction })}
                    aria-label={`Rebase action for ${orig?.shortId}`}
                    className="h-7 px-2 rounded-md text-xs font-medium bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500 shrink-0"
                  >
                    {ACTIONS.map((a) => (
                      <option
                        key={a.value}
                        value={a.value}
                        disabled={!canSquash && (a.value === 'squash' || a.value === 'fixup')}
                      >
                        {a.label}
                      </option>
                    ))}
                  </select>

                  <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                    {orig?.shortId}
                  </span>

                  <span
                    className={`text-xs flex-1 min-w-0 truncate ${
                      isDropped ? 'line-through text-[var(--text-muted)]' : 'font-medium'
                    }`}
                  >
                    {item.summary}
                  </span>

                  <span className="text-[11px] text-[var(--text-muted)] shrink-0 hidden sm:inline">
                    {orig?.author.name}
                  </span>
                </div>

                {/* Inline Message Editor for Reword or Squash */}
                {(item.action === 'reword' || item.action === 'squash') && (
                  <div className="mt-2.5 pl-8 space-y-1.5">
                    <input
                      type="text"
                      value={item.summary}
                      onChange={(e) => updateItem(idx, { summary: e.target.value })}
                      placeholder="Commit summary..."
                      className="w-full h-7 px-2.5 text-xs rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                    />
                    <input
                      type="text"
                      value={item.body}
                      onChange={(e) => updateItem(idx, { body: e.target.value })}
                      placeholder="Optional extended message..."
                      className="w-full h-7 px-2.5 text-xs rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-muted)] focus:outline-none focus:border-teal-500"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--surface-sidebar)] flex items-center justify-between gap-3">
          <span className="text-[11px] text-[var(--text-muted)]">
            Full Undo (⌘Z / Ctrl+Z) is available after rebasing.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onExecute(items)}
              className="h-8 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
            >
              Start Rebase
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
