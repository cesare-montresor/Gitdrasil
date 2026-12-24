import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  FileDown,
  FolderOpen,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  Link2,
  ListOrdered,
  Pencil,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
} from 'lucide-react';
import { GraphRow, RepoState } from '../git/types';
import { getLinearChildrenOfCommit } from '../git/engine';

interface CommitGraphProps {
  repo: RepoState;
  rows: GraphRow[];
  maxLanes: number;
  selectedId: string | null; // '__WIP__' or commit sha
  wipSummaryText: string;
  onSelectRow: (id: string) => void;
  onCheckoutBranch: (name: string) => void;
  onCheckoutCommit: (sha: string) => void;
  onCreateBranchAt: (sha: string) => void;
  onCreateTagAt: (sha: string) => void;
  onMergeBranch: (sourceBranch: string) => void;
  onRebaseBranch: (ontoBranch: string) => void;
  onDragMerge: (sourceBranch: string, targetBranch: string) => void;
  onDragRebase: (sourceBranch: string, targetBranch: string) => void;
  onCherryPick: (sha: string) => void;
  onRevertCommit: (sha: string) => void;
  onResetToCommit: (sha: string, mode: 'soft' | 'mixed' | 'hard') => void;
  onEditCommitMessage: (sha: string) => void;
  onDropCommit: (sha: string) => void;
  onMoveCommit: (sha: string, direction: 'up' | 'down') => void;
  onInteractiveRebase: (baseCommitId: string) => void;
  onCreatePatch: (sha: string) => void;
  onCopyCommitLink: (sha: string) => void;
  onBrowseCommit: (sha: string) => void;
  onCopySha: (sha: string) => void;
  onOpenConflictResolver: () => void;
  onAbortMerge: () => void;
  rowHeight?: 34 | 38 | 44;
  showAuthorColumn?: boolean;
  dateFormat?: 'relative' | 'iso';
}

const LANE_SPACING = 18;
const GRAPH_PAD_X = 16;

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatIsoDate(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ContextMenuState {
  x: number;
  y: number;
  row: GraphRow;
}

interface DropPromptState {
  sourceBranch: string;
  targetBranch: string;
}

const VIRTUALIZE_THRESHOLD = 60;
const VIRTUAL_OVERSCAN = 16;

export const CommitGraph: React.FC<CommitGraphProps> = React.memo(({
  repo,
  rows,
  maxLanes,
  selectedId,
  wipSummaryText,
  onSelectRow,
  onCheckoutBranch,
  onCheckoutCommit,
  onCreateBranchAt,
  onCreateTagAt,
  onMergeBranch,
  onRebaseBranch,
  onDragMerge,
  onDragRebase,
  onCherryPick,
  onRevertCommit,
  onResetToCommit,
  onEditCommitMessage,
  onDropCommit,
  onMoveCommit,
  onInteractiveRebase,
  onCreatePatch,
  onCopyCommitLink,
  onBrowseCommit,
  onCopySha,
  onOpenConflictResolver,
  onAbortMerge,
  rowHeight = 38,
  showAuthorColumn = true,
  dateFormat = 'relative',
}) => {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [resetSubmenuOpen, setResetSubmenuOpen] = useState(false);
  const [dragOverRowId, setDragOverRowId] = useState<string | null>(null);
  const [dropPrompt, setDropPrompt] = useState<DropPromptState | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(900);
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncHeight = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (rows.length <= VIRTUALIZE_THRESHOLD) return;
    const nextTop = e.currentTarget.scrollTop;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTop(nextTop);
    });
  };

  useEffect(() => {
    const close = () => {
      setContextMenu(null);
      setResetSubmenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setResetSubmenuOpen(false);
        setDropPrompt(null);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const graphColWidth = Math.max(72, GRAPH_PAD_X * 2 + Math.max(1, maxLanes) * LANE_SPACING);
  const activeBranch = repo.head.type === 'branch' ? repo.head.ref : null;
  const unresolvedConflicts = repo.mergeState?.inProgress
    ? Object.values(repo.mergeState.conflicts).filter((c) => !c.resolved).length
    : 0;

  const handleRowDrop = (e: React.DragEvent, row: GraphRow) => {
    e.preventDefault();
    setDragOverRowId(null);
    const draggedBranch = e.dataTransfer.getData('text/keel-branch');
    if (!draggedBranch || row.type !== 'commit') return;
    const targetBranch = row.localBranches[0] ?? activeBranch;
    if (!targetBranch || targetBranch === draggedBranch) return;
    setDropPrompt({ sourceBranch: draggedBranch, targetBranch });
  };

  return (
    <div ref={containerRef} className="flex-1 flex flex-col min-w-0 h-full bg-[var(--surface-canvas)] text-[var(--text-primary)] relative">
      {/* Active Merge Conflict Banner */}
      {repo.mergeState?.inProgress && (
        <div className="shrink-0 px-4 py-2.5 bg-amber-500/12 dark:bg-amber-500/14 border-b border-amber-500/35 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-semibold text-amber-900 dark:text-amber-200 whitespace-nowrap">
              Merge in progress
            </span>
            <span className="text-amber-800/80 dark:text-amber-200/80 truncate font-mono">
              {repo.mergeState.sourceBranch} → {repo.mergeState.targetBranch}
            </span>
            <span className="text-amber-800 dark:text-amber-300 tabular-nums whitespace-nowrap">
              · {unresolvedConflicts} unresolved conflict{unresolvedConflicts === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenConflictResolver}
              className="px-3 py-1 rounded-md text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap"
            >
              Open Conflict Resolver
            </button>
            <button
              type="button"
              onClick={onAbortMerge}
              className="px-2.5 py-1 rounded-md text-xs font-medium border border-amber-600/40 text-amber-900 dark:text-amber-200 hover:bg-amber-500/15 transition-colors whitespace-nowrap"
            >
              Abort Merge
            </button>
          </div>
        </div>
      )}

      {/* Column Headers */}
      <div className="shrink-0 flex items-center h-8 px-3 text-[11px] font-semibold text-[var(--text-muted)] bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)] select-none">
        <div style={{ width: graphColWidth }} className="shrink-0">
          Graph
        </div>
        <div className="flex-1 min-w-0 pr-3">Branch &amp; Commit Message</div>
        {showAuthorColumn && <div className="w-32 hidden xl:block shrink-0">Author</div>}
        <div className="w-20 shrink-0 text-right pr-3">SHA</div>
        <div className={`${dateFormat === 'iso' ? 'w-32' : 'w-20'} shrink-0 text-right`}>Date</div>
      </div>

      {/* Scrollable Commit Rows (virtualized for large histories) */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overflow-x-hidden"
      >
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-56 text-center px-6">
            <GitCommitHorizontal className="w-8 h-8 text-slate-400 dark:text-slate-600 mb-2" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No matching commits
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Clear your search filter or reset branch visibility in the left sidebar.
            </p>
          </div>
        ) : (() => {
          const useVirtual = rows.length > VIRTUALIZE_THRESHOLD;
          const startIdx = useVirtual
            ? Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_OVERSCAN)
            : 0;
          const visibleCount = useVirtual
            ? Math.ceil(viewportHeight / rowHeight) + VIRTUAL_OVERSCAN * 2
            : rows.length;
          const endIdx = useVirtual ? Math.min(rows.length, startIdx + visibleCount) : rows.length;
          const padTop = useVirtual ? startIdx * rowHeight : 0;
          const padBottom = useVirtual ? Math.max(0, (rows.length - endIdx) * rowHeight) : 0;
          const visibleRows = useVirtual ? rows.slice(startIdx, endIdx) : rows;

          return (
            <div style={useVirtual ? { paddingTop: padTop, paddingBottom: padBottom } : undefined}>
              {visibleRows.map((row) => {
                const isSelected = selectedId === row.id;
                const isDragOver = dragOverRowId === row.id;
                const cx = GRAPH_PAD_X + row.lane * LANE_SPACING;
                const cy = rowHeight / 2;

            return (
              <div
                key={row.id}
                onClick={() => onSelectRow(row.id)}
                onContextMenu={(e) => {
                  if (row.type !== 'commit') return;
                  e.preventDefault();
                  onSelectRow(row.id);
                  setResetSubmenuOpen(false);
                  setContextMenu({
                    x: Math.min(e.clientX, window.innerWidth - 280),
                    y: Math.max(12, Math.min(e.clientY, window.innerHeight - 480)),
                    row,
                  });
                }}
                onDragOver={(e) => {
                  if (row.type === 'commit' && row.localBranches.length > 0) {
                    e.preventDefault();
                    setDragOverRowId(row.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverRowId === row.id) setDragOverRowId(null);
                }}
                onDrop={(e) => handleRowDrop(e, row)}
                style={{ height: rowHeight }}
                className={`flex items-center px-3 border-b border-[#F1F5F9] dark:border-[#1B202C] cursor-pointer transition-colors select-none ${
                  isDragOver
                    ? 'bg-teal-500/20 ring-1 ring-inset ring-teal-500'
                    : isSelected
                      ? 'bg-teal-600/10 dark:bg-teal-500/14'
                      : 'hover:bg-slate-50 dark:hover:bg-[#191E2A]'
                }`}
              >
                {/* SVG Multi-Lane Graph Cell */}
                <div style={{ width: graphColWidth, height: rowHeight }} className="shrink-0 relative">
                  <svg
                    width={graphColWidth}
                    height={rowHeight}
                    className="block overflow-visible"
                    aria-hidden="true"
                  >
                    {/* Straight passing lanes */}
                    {row.passingLanes.map((p) => {
                      const px = GRAPH_PAD_X + p.lane * LANE_SPACING;
                      return (
                        <line
                          key={`pass-${p.lane}`}
                          x1={px}
                          y1={0}
                          x2={px}
                          y2={rowHeight}
                          stroke={p.color}
                          strokeWidth={2}
                          strokeOpacity={0.85}
                        />
                      );
                    })}

                    {/* Incoming connectors (top edge to node center) */}
                    {row.incomingLines.map((conn, idx) => {
                      const x1 = GRAPH_PAD_X + conn.fromLane * LANE_SPACING;
                      const x2 = GRAPH_PAD_X + conn.toLane * LANE_SPACING;
                      const d =
                        x1 === x2
                          ? `M ${x1} 0 L ${x2} ${cy}`
                          : `M ${x1} 0 C ${x1} ${cy * 0.65}, ${x2} ${cy * 0.35}, ${x2} ${cy}`;
                      return (
                        <path
                          key={`in-${idx}`}
                          d={d}
                          fill="none"
                          stroke={conn.color}
                          strokeWidth={2}
                          strokeDasharray={conn.dashed ? '3 3' : undefined}
                        />
                      );
                    })}

                    {/* Outgoing connectors (node center to bottom edge) */}
                    {row.outgoingLines.map((conn, idx) => {
                      const x1 = GRAPH_PAD_X + conn.fromLane * LANE_SPACING;
                      const x2 = GRAPH_PAD_X + conn.toLane * LANE_SPACING;
                      const d =
                        x1 === x2
                          ? `M ${x1} ${cy} L ${x2} ${rowHeight}`
                          : `M ${x1} ${cy} C ${x1} ${cy + (rowHeight - cy) * 0.65}, ${x2} ${cy + (rowHeight - cy) * 0.35}, ${x2} ${rowHeight}`;
                      return (
                        <path
                          key={`out-${idx}`}
                          d={d}
                          fill="none"
                          stroke={conn.color}
                          strokeWidth={2}
                          strokeDasharray={conn.dashed ? '3 3' : undefined}
                        />
                      );
                    })}

                    {/* Commit / WIP Node */}
                    {row.type === 'wip' ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5.5}
                        className="fill-white dark:fill-[#13161E]"
                        stroke={row.color}
                        strokeWidth={2}
                        strokeDasharray="2.5 2"
                      />
                    ) : row.isHead ? (
                      <>
                        <circle
                          cx={cx}
                          cy={cy}
                          r={7.5}
                          fill="none"
                          stroke={row.color}
                          strokeWidth={1.75}
                          strokeOpacity={0.55}
                        />
                        <circle cx={cx} cy={cy} r={4.5} fill={row.color} />
                      </>
                    ) : row.isMergeCommit ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={5}
                        className="fill-white dark:fill-[#13161E]"
                        stroke={row.color}
                        strokeWidth={2.5}
                      />
                    ) : (
                      <circle cx={cx} cy={cy} r={4.5} fill={row.color} />
                    )}
                  </svg>
                </div>

                {/* Ref Markers + Commit Summary */}
                <div className="flex-1 flex items-center gap-2 min-w-0 pr-3">
                  {row.type === 'wip' ? (
                    <>
                      <span className="px-1.5 py-0.5 rounded-[4px] font-mono text-[11px] font-semibold border border-dashed border-amber-500/70 text-amber-700 dark:text-amber-300 bg-amber-500/10 shrink-0">
                        WIP
                      </span>
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {wipSummaryText}
                      </span>
                    </>
                  ) : (
                    <>
                      {/* Local Branch Pointers (draggable!) */}
                      {row.localBranches.map((bName) => {
                        const isActiveHead = activeBranch === bName;
                        const bColor = repo.branches[bName]?.color ?? row.color;
                        return (
                          <span
                            key={`loc-${bName}`}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              e.dataTransfer.setData('text/keel-branch', bName);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (!isActiveHead) onCheckoutBranch(bName);
                            }}
                            title={
                              isActiveHead
                                ? `Active branch (HEAD): ${bName}`
                                : `Branch ${bName} — double-click to checkout or drag onto another branch`
                            }
                            style={{
                              borderColor: bColor,
                              backgroundColor: isActiveHead ? bColor : undefined,
                            }}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] font-mono text-[11px] font-medium border shrink-0 cursor-grab active:cursor-grabbing ${
                              isActiveHead
                                ? 'text-slate-950 font-semibold'
                                : 'text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-[#1E2433]'
                            }`}
                          >
                            {isActiveHead ? (
                              <Check className="w-3 h-3 shrink-0" />
                            ) : (
                              <GitBranch className="w-3 h-3 shrink-0" style={{ color: bColor }} />
                            )}
                            <span>{bName}</span>
                          </span>
                        );
                      })}

                      {/* Remote Branch Pointers */}
                      {row.remoteBranches.map((rName) => (
                        <span
                          key={`rem-${rName}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] font-mono text-[11px] border border-slate-300 dark:border-[#343E54] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#1B202E] shrink-0"
                        >
                          <Globe className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                          <span>{rName}</span>
                        </span>
                      ))}

                      {/* Tag Pointers */}
                      {row.tags.map((tName) => (
                        <span
                          key={`tag-${tName}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] font-mono text-[11px] border border-amber-500/50 text-amber-700 dark:text-amber-300 bg-amber-500/10 shrink-0"
                        >
                          <Tag className="w-2.5 h-2.5 shrink-0" />
                          <span>{tName}</span>
                        </span>
                      ))}

                      {/* Detached HEAD indicator */}
                      {row.isHead && repo.head.type === 'detached' && (
                        <span className="px-1.5 py-0.5 rounded-[4px] font-mono text-[11px] font-semibold bg-rose-600 text-white shrink-0">
                          HEAD
                        </span>
                      )}

                      {/* Stash indicator if stashes sit on this base commit */}
                      {(row.stashCount ?? 0) > 0 && (
                        <span
                          title={`${row.stashCount} stash(es) based on this commit`}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 shrink-0"
                        >
                          <Archive className="w-3 h-3" />
                        </span>
                      )}

                      <span
                        className={`text-[13px] truncate ${
                          row.isHead
                            ? 'font-semibold text-slate-900 dark:text-slate-50'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {row.commit?.summary}
                      </span>
                    </>
                  )}
                </div>

                {/* Author */}
                {showAuthorColumn && (
                  <div className="w-32 hidden xl:flex items-center gap-2 shrink-0 min-w-0">
                    {row.commit && (
                      <>
                        <span
                          style={{ backgroundColor: `${row.commit.author.color}24`, color: row.commit.author.color }}
                          className="w-5 h-5 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0"
                        >
                          {row.commit.author.initials}
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-400 truncate">
                          {row.commit.author.name}
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Short SHA */}
                <div className="w-20 shrink-0 text-right pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {row.commit ? row.commit.shortId : '—'}
                </div>

                {/* Timestamp */}
                <div
                  className={`${dateFormat === 'iso' ? 'w-32 font-mono' : 'w-20'} shrink-0 text-right text-[11px] tabular-nums text-slate-500 dark:text-slate-400`}
                >
                  {row.commit
                    ? dateFormat === 'iso'
                      ? formatIsoDate(row.commit.timestamp)
                      : formatRelativeTime(row.commit.timestamp)
                    : 'Now'}
                </div>
              </div>
            );
          })}
            </div>
          );
        })()}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && contextMenu.row.commit && (() => {
        const targetCommit = contextMenu.row.commit;
        const linearChildren = getLinearChildrenOfCommit(repo, targetCommit.id);
        const branchTargetLabel = activeBranch || 'HEAD';
        const openSubLeft = contextMenu.x + 260 + 250 > window.innerWidth;
        const closeMenu = () => {
          setContextMenu(null);
          setResetSubmenuOpen(false);
        };

        return (
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-50 w-64 py-1.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl text-xs"
          >
            <div className="px-3 py-1 text-[11px] font-mono text-[var(--text-muted)] border-b border-[var(--border-subtle)] mb-1 truncate">
              {targetCommit.shortId} · {targetCommit.summary}
            </div>

            {contextMenu.row.localBranches.map((b) =>
              b !== activeBranch ? (
                <React.Fragment key={`ctx-${b}`}>
                  <ContextItem
                    icon={<GitBranch className="w-3.5 h-3.5" />}
                    label={`Checkout '${b}'`}
                    onClick={() => {
                      onCheckoutBranch(b);
                      closeMenu();
                    }}
                  />
                  {activeBranch && (
                    <>
                      <ContextItem
                        icon={<GitMerge className="w-3.5 h-3.5" />}
                        label={`Merge '${b}' into '${activeBranch}'`}
                        onClick={() => {
                          onMergeBranch(b);
                          closeMenu();
                        }}
                      />
                      <ContextItem
                        icon={<GitCommitHorizontal className="w-3.5 h-3.5" />}
                        label={`Rebase '${activeBranch}' onto '${b}'`}
                        onClick={() => {
                          onRebaseBranch(b);
                          closeMenu();
                        }}
                      />
                    </>
                  )}
                </React.Fragment>
              ) : null
            )}

            <ContextItem
              icon={<GitCommitHorizontal className="w-3.5 h-3.5" />}
              label="Checkout this commit"
              onClick={() => {
                onCheckoutCommit(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<FolderOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
              label="Browse repository at this commit"
              onClick={() => {
                onBrowseCommit(contextMenu.row.id);
                closeMenu();
              }}
            />

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <ContextItem
              icon={<GitBranchPlus className="w-3.5 h-3.5" />}
              label="Create branch here"
              onClick={() => {
                onCreateBranchAt(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<GitMerge className="w-3.5 h-3.5" />}
              label="Cherry-pick commit"
              onClick={() => {
                onCherryPick(contextMenu.row.id);
                closeMenu();
              }}
            />

            {/* Nested Reset Submenu (Soft / Mixed / Hard) */}
            <div
              className="relative"
              onMouseEnter={() => setResetSubmenuOpen(true)}
              onMouseLeave={() => setResetSubmenuOpen(false)}
            >
              <button
                type="button"
                onClick={() => setResetSubmenuOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Undo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
                  <span className="truncate">Reset {branchTargetLabel} to this commit</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
              </button>

              {resetSubmenuOpen && (
                <div
                  className={`absolute top-0 ${
                    openSubLeft ? 'right-full mr-1' : 'left-full ml-1'
                  } w-64 py-1.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl z-50`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onResetToCommit(contextMenu.row.id, 'soft');
                      closeMenu();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      Soft — keep all changes
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetToCommit(contextMenu.row.id, 'mixed');
                      closeMenu();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      Mixed — keep working copy, reset index
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetToCommit(contextMenu.row.id, 'hard');
                      closeMenu();
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-rose-500/12 transition-colors"
                  >
                    <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      Hard — discard all changes
                    </div>
                  </button>
                </div>
              )}
            </div>

            <ContextItem
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              label="Revert commit"
              onClick={() => {
                onRevertCommit(contextMenu.row.id);
                closeMenu();
              }}
            />

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            {linearChildren.length > 0 && (
              <ContextItem
                icon={<ListOrdered className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                label={`Interactive Rebase ${linearChildren.length} child${linearChildren.length === 1 ? '' : 'ren'} of ${targetCommit.shortId}`}
                onClick={() => {
                  onInteractiveRebase(contextMenu.row.id);
                  closeMenu();
                }}
              />
            )}
            <ContextItem
              icon={<Pencil className="w-3.5 h-3.5" />}
              label="Edit commit message"
              onClick={() => {
                onEditCommitMessage(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<Trash2 className="w-3.5 h-3.5 text-rose-500" />}
              label="Drop commit"
              danger
              onClick={() => {
                onDropCommit(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<ArrowUp className="w-3.5 h-3.5" />}
              label="Move commit up"
              onClick={() => {
                onMoveCommit(contextMenu.row.id, 'up');
                closeMenu();
              }}
            />
            <ContextItem
              icon={<ArrowDown className="w-3.5 h-3.5" />}
              label="Move commit down"
              onClick={() => {
                onMoveCommit(contextMenu.row.id, 'down');
                closeMenu();
              }}
            />

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <ContextItem
              icon={<Copy className="w-3.5 h-3.5" />}
              label="Copy commit SHA"
              onClick={() => {
                onCopySha(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<Link2 className="w-3.5 h-3.5" />}
              label="Copy link to commit on remote"
              onClick={() => {
                onCopyCommitLink(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<FileDown className="w-3.5 h-3.5" />}
              label="Create patch from commit"
              onClick={() => {
                onCreatePatch(contextMenu.row.id);
                closeMenu();
              }}
            />
            <ContextItem
              icon={<Tag className="w-3.5 h-3.5" />}
              label="Create tag here"
              onClick={() => {
                onCreateTagAt(contextMenu.row.id);
                closeMenu();
              }}
            />
          </div>
        );
      })()}

      {/* Drag-and-Drop Branch Operation Modal */}
      {dropPrompt && (
        <div
          onClick={() => setDropPrompt(null)}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-lg bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#343E54] shadow-2xl p-4"
          >
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Branch Action
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Dropped <span className="font-mono text-teal-600 dark:text-teal-400">{dropPrompt.sourceBranch}</span> onto{' '}
              <span className="font-mono text-slate-900 dark:text-slate-100">{dropPrompt.targetBranch}</span>.
            </p>
            <div className="flex flex-col gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  onDragMerge(dropPrompt.sourceBranch, dropPrompt.targetBranch);
                  setDropPrompt(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors text-left"
              >
                <GitMerge className="w-4 h-4 shrink-0" />
                <span>
                  Merge <span className="font-mono">{dropPrompt.sourceBranch}</span> into{' '}
                  <span className="font-mono">{dropPrompt.targetBranch}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onDragRebase(dropPrompt.sourceBranch, dropPrompt.targetBranch);
                  setDropPrompt(null);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium bg-slate-100 dark:bg-[#242C3E] hover:bg-slate-200 dark:hover:bg-[#2E3850] text-slate-800 dark:text-slate-100 transition-colors text-left"
              >
                <GitCommitHorizontal className="w-4 h-4 shrink-0" />
                <span>
                  Rebase <span className="font-mono">{dropPrompt.sourceBranch}</span> onto{' '}
                  <span className="font-mono">{dropPrompt.targetBranch}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDropPrompt(null)}
                className="w-full px-3 py-1.5 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

interface ContextItemProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}

const ContextItem: React.FC<ContextItemProps> = ({ icon, label, onClick, danger }) => (
  <button
    type="button"
    onClick={onClick}
    className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left transition-colors ${
      danger
        ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/12'
        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#283146]'
    }`}
  >
    <span className="shrink-0 opacity-80">{icon}</span>
    <span className="truncate">{label}</span>
  </button>
);
