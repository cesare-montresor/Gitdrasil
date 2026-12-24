import React, { useEffect, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  GitPullRequest,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { RepoState } from '../git/types';
import { getAheadBehind } from '../git/engine';
import { SnapshotRefTarget } from './RepoSnapshotView';

interface RepoSidebarProps {
  repo: RepoState;
  soloBranches: Set<string>;
  hiddenBranches: Set<string>;
  selectedPrId: number | null;
  selectedStashId: string | null;
  onCheckoutBranch: (name: string) => void;
  onCheckoutCommit: (sha: string) => void;
  onCreateBranch: (fromCommitId?: string) => void;
  onCreateTagAt: (commitId: string) => void;
  onRenameBranch: (oldName: string) => void;
  onMergeBranch: (sourceBranch: string) => void;
  onRebaseBranch: (ontoBranch: string) => void;
  onDeleteBranch: (name: string) => void;
  onResetToCommit: (sha: string, mode: 'soft' | 'mixed' | 'hard') => void;
  onEditCommitMessage: (sha: string) => void;
  onRevertCommit: (sha: string) => void;
  onPull: () => void;
  onPush: () => void;
  onToggleSoloBranch: (refName: string) => void;
  onToggleHideBranch: (refName: string) => void;
  onClearVisibilityFilters: () => void;
  onSelectCommit: (commitId: string) => void;
  onBrowseSnapshot: (target: SnapshotRefTarget) => void;
  onDeleteTag: (name: string) => void;
  onSelectStash: (stashId: string) => void;
  onPopStash: (stashId: string) => void;
  onApplyStash: (stashId: string) => void;
  onDropStash: (stashId: string) => void;
  onSelectPr: (prId: number) => void;
  onCopyText: (value: string, label: string) => void;
  onFetch: () => void;
}

type SidebarContextMenuState =
  | { kind: 'local-branch'; x: number; y: number; branchName: string; commitId: string }
  | { kind: 'remote-branch'; x: number; y: number; fullName: string; commitId: string }
  | { kind: 'tag'; x: number; y: number; tagName: string; commitId: string }
  | { kind: 'stash'; x: number; y: number; stashId: string; stashLabel: string }
  | { kind: 'pr'; x: number; y: number; prId: number; sourceBranch: string };

export const RepoSidebar: React.FC<RepoSidebarProps> = React.memo(({
  repo,
  soloBranches,
  hiddenBranches,
  selectedPrId,
  selectedStashId,
  onCheckoutBranch,
  onCheckoutCommit,
  onCreateBranch,
  onCreateTagAt,
  onRenameBranch,
  onMergeBranch,
  onRebaseBranch,
  onDeleteBranch,
  onResetToCommit,
  onEditCommitMessage,
  onRevertCommit,
  onPull,
  onPush,
  onToggleSoloBranch,
  onToggleHideBranch,
  onClearVisibilityFilters,
  onSelectCommit,
  onBrowseSnapshot,
  onDeleteTag,
  onSelectStash,
  onPopStash,
  onApplyStash,
  onDropStash,
  onSelectPr,
  onCopyText,
  onFetch,
}) => {
  const [sections, setSections] = useState({
    local: true,
    remote: true,
    prs: true,
    tags: true,
    stashes: true,
  });
  const [refFilter, setRefFilter] = useState('');
  const [expandedRemotes, setExpandedRemotes] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<SidebarContextMenuState | null>(null);
  const [resetSubmenuOpen, setResetSubmenuOpen] = useState(false);

  useEffect(() => {
    if (!contextMenu) {
      setResetSubmenuOpen(false);
      return;
    }
    const dismiss = () => {
      setContextMenu(null);
      setResetSubmenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('click', dismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const toggle = (key: keyof typeof sections) =>
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const toggleRemoteGroup = (remoteName: string) =>
    setExpandedRemotes((prev) => ({ ...prev, [remoteName]: !(prev[remoteName] ?? true) }));

  const q = refFilter.trim().toLowerCase();
  const currentBranch = repo.head.type === 'branch' ? repo.head.ref : null;

  const localBranches = Object.values(repo.branches)
    .filter((b) => !q || b.name.toLowerCase().includes(q))
    .sort((a, b) => {
      if (a.name === repo.defaultBranch) return -1;
      if (b.name === repo.defaultBranch) return 1;
      return a.name.localeCompare(b.name);
    });

  const remoteGroups = Object.values(repo.remoteBranches)
    .filter((r) => !q || r.fullName.toLowerCase().includes(q))
    .reduce<Record<string, typeof repo.remoteBranches[string][]>>((acc, rbr) => {
      const remoteKey = rbr.remote || 'origin';
      if (!acc[remoteKey]) acc[remoteKey] = [];
      acc[remoteKey].push(rbr);
      return acc;
    }, {});

  const sortedRemoteNames = Object.keys(remoteGroups).sort((a, b) => {
    if (a === 'origin') return -1;
    if (b === 'origin') return 1;
    return a.localeCompare(b);
  });
  for (const key of sortedRemoteNames) {
    remoteGroups[key].sort((a, b) => a.name.localeCompare(b.name));
  }
  const totalRemoteBranches = sortedRemoteNames.reduce(
    (sum, k) => sum + remoteGroups[k].length,
    0
  );

  const tags = Object.values(repo.tags)
    .filter((t) => !q || t.name.toLowerCase().includes(q))
    .sort((a, b) => b.createdAt - a.createdAt);

  const openPrs = repo.pullRequests.filter(
    (p) =>
      p.status === 'open' &&
      (!q ||
        p.title.toLowerCase().includes(q) ||
        p.sourceBranch.toLowerCase().includes(q) ||
        `#${p.id}`.includes(q))
  );

  const stashes = repo.stashes.filter(
    (st) => !q || st.message.toLowerCase().includes(q) || st.branchName.toLowerCase().includes(q)
  );

  const hasFilterActive = soloBranches.size > 0 || hiddenBranches.size > 0;

  const clampMenuPos = (clientX: number, clientY: number, menuHeight = 360) => ({
    x: Math.min(clientX, window.innerWidth - 260),
    y: Math.min(clientY, Math.max(12, window.innerHeight - menuHeight)),
  });

  const closeMenu = () => {
    setContextMenu(null);
    setResetSubmenuOpen(false);
  };

  return (
    <aside className="w-[248px] shrink-0 h-full overflow-y-auto select-none bg-[var(--surface-sidebar)] border-r border-[var(--border-subtle)] text-[var(--text-primary)] flex flex-col">
      {/* Sidebar Filter Input */}
      <div className="p-2 border-b border-[var(--border-subtle)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={refFilter}
            onChange={(e) => setRefFilter(e.target.value)}
            placeholder="Filter branches, tags..."
            aria-label="Filter branches, remotes, and tags"
            className="w-full h-7 pl-8 pr-6 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-teal-500 transition-colors"
          />
          {refFilter && (
            <button
              type="button"
              onClick={() => setRefFilter('')}
              aria-label="Clear sidebar filter"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {hasFilterActive && (
        <div className="px-3 py-2 border-b border-[var(--border-subtle)] bg-teal-500/8 flex items-center justify-between gap-2 text-xs">
          <span className="text-teal-700 dark:text-teal-300 font-medium truncate">
            {soloBranches.size > 0
              ? `Soloing ${soloBranches.size} ref${soloBranches.size > 1 ? 's' : ''}`
              : `${hiddenBranches.size} hidden`}
          </span>
          <button
            type="button"
            onClick={onClearVisibilityFilters}
            className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] underline shrink-0"
          >
            Reset
          </button>
        </div>
      )}

      {/* LOCAL BRANCHES */}
      <SectionHeader
        title="Local"
        count={localBranches.length}
        open={sections.local}
        onToggle={() => toggle('local')}
        icon={<GitBranch className="w-3.5 h-3.5" />}
        action={
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCreateBranch();
            }}
            title="Create new branch"
            className="p-1 rounded hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        }
      />
      {sections.local && (
        <div className="pb-2">
          {localBranches.map((br) => {
            const isCurrent = currentBranch === br.name;
            const { ahead, behind } = getAheadBehind(repo, br.name);
            const isSolo = soloBranches.has(br.name);
            const isHidden = hiddenBranches.has(br.name);
            return (
              <div
                key={br.name}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/keel-branch', br.name);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => onSelectCommit(br.commitId)}
                onDoubleClick={() => {
                  if (!isCurrent) onCheckoutBranch(br.name);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const pos = clampMenuPos(e.clientX, e.clientY, 440);
                  setResetSubmenuOpen(false);
                  setContextMenu({
                    kind: 'local-branch',
                    x: pos.x,
                    y: pos.y,
                    branchName: br.name,
                    commitId: br.commitId,
                  });
                }}
                title={
                  isCurrent
                    ? `Current branch: ${br.name} · Right-click for actions & snapshot preview`
                    : `Double-click to checkout '${br.name}' · Right-click for actions & snapshot preview`
                }
                className={`flex items-center justify-between gap-1.5 h-8 px-3 text-xs cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-teal-600/14 text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-primary)]/85 hover:bg-[var(--surface-elevated)]/70'
                } ${isHidden ? 'opacity-45' : ''}`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isCurrent ? (
                    <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  ) : (
                    <GitBranch
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: br.color ?? '#94A3B8' }}
                    />
                  )}
                  <span className="truncate font-mono text-[12px]">{br.name}</span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isSolo && (
                    <Eye
                      className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0"
                      aria-label="Soloed"
                    />
                  )}
                  {isHidden && (
                    <EyeOff
                      className="w-3 h-3 text-[var(--text-muted)] shrink-0"
                      aria-label="Hidden"
                    />
                  )}
                  {(ahead > 0 || behind > 0) && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {ahead > 0 ? `↑${ahead}` : ''}
                      {behind > 0 ? `↓${behind}` : ''}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* REMOTE BRANCHES */}
      <SectionHeader
        title="Remote"
        count={totalRemoteBranches}
        open={sections.remote}
        onToggle={() => toggle('remote')}
        icon={<Globe className="w-3.5 h-3.5" />}
        action={
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFetch();
            }}
            title="Fetch all remotes"
            className="p-1 rounded hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        }
      />
      {sections.remote && (
        <div className="pb-2">
          {sortedRemoteNames.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-[var(--text-muted)]">
              No remote branches matched.
            </p>
          ) : (
            sortedRemoteNames.map((remoteName) => {
              const branches = remoteGroups[remoteName];
              const isOpen = expandedRemotes[remoteName] ?? true;
              return (
                <div key={remoteName}>
                  <button
                    type="button"
                    onClick={() => toggleRemoteGroup(remoteName)}
                    className="w-full flex items-center justify-between h-7 px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]/60 transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3 h-3 opacity-70 shrink-0" />
                      )}
                      <Globe className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="font-mono text-[11.5px] truncate">{remoteName}</span>
                    </div>
                    <span className="font-mono text-[10px] tabular-nums opacity-70">
                      {branches.length}
                    </span>
                  </button>

                  {isOpen &&
                    branches.map((rbr) => {
                      const isSolo = soloBranches.has(rbr.fullName);
                      const isHidden = hiddenBranches.has(rbr.fullName);
                      return (
                        <div
                          key={rbr.fullName}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/keel-branch', rbr.fullName);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onClick={() => onSelectCommit(rbr.commitId)}
                          onDoubleClick={() => onCheckoutBranch(rbr.fullName)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            const pos = clampMenuPos(e.clientX, e.clientY, 340);
                            setContextMenu({
                              kind: 'remote-branch',
                              x: pos.x,
                              y: pos.y,
                              fullName: rbr.fullName,
                              commitId: rbr.commitId,
                            });
                          }}
                          title={`Double-click to checkout ${rbr.fullName} · Right-click for actions`}
                          className={`flex items-center justify-between gap-1.5 h-7 pl-7 pr-3 text-xs text-[var(--text-muted)] hover:bg-[var(--surface-elevated)]/70 hover:text-[var(--text-primary)] cursor-pointer transition-colors ${
                            isHidden ? 'opacity-45' : ''
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <GitBranch className="w-3 h-3 opacity-65 shrink-0" />
                            <span className="truncate font-mono text-[11.5px]">{rbr.name}</span>
                          </div>
                          {(isSolo || isHidden) && (
                            <span className="shrink-0">
                              {isSolo ? (
                                <Eye className="w-3 h-3 text-teal-500" />
                              ) : (
                                <EyeOff className="w-3 h-3 opacity-70" />
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* PULL REQUESTS */}
      <SectionHeader
        title="Pull Requests"
        count={openPrs.length}
        open={sections.prs}
        onToggle={() => toggle('prs')}
        icon={<GitPullRequest className="w-3.5 h-3.5" />}
      />
      {sections.prs && (
        <div className="pb-2">
          {openPrs.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-[var(--text-muted)]">No open pull requests.</p>
          ) : (
            openPrs.map((pr) => {
              const isSelected = selectedPrId === pr.id;
              return (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => onSelectPr(pr.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const pos = clampMenuPos(e.clientX, e.clientY, 190);
                    setContextMenu({
                      kind: 'pr',
                      x: pos.x,
                      y: pos.y,
                      prId: pr.id,
                      sourceBranch: pr.sourceBranch,
                    });
                  }}
                  className={`w-full text-left flex flex-col gap-0.5 px-3 py-2 text-xs transition-colors ${
                    isSelected
                      ? 'bg-teal-600/14 text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)]/85 hover:bg-[var(--surface-elevated)]/70'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] tabular-nums text-teal-600 dark:text-teal-400 shrink-0">
                      #{pr.id}
                    </span>
                    <span className="truncate font-medium">{pr.title}</span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                    {pr.sourceBranch} → {pr.targetBranch}
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {/* TAGS */}
      <SectionHeader
        title="Tags"
        count={tags.length}
        open={sections.tags}
        onToggle={() => toggle('tags')}
        icon={<Tag className="w-3.5 h-3.5" />}
      />
      {sections.tags && (
        <div className="pb-2">
          {tags.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-[var(--text-muted)]">No tags created.</p>
          ) : (
            tags.map((tag) => (
              <div
                key={tag.name}
                onClick={() => onSelectCommit(tag.commitId)}
                onDoubleClick={() => onBrowseSnapshot({ kind: 'tag', name: tag.name })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const pos = clampMenuPos(e.clientX, e.clientY, 260);
                  setContextMenu({
                    kind: 'tag',
                    x: pos.x,
                    y: pos.y,
                    tagName: tag.name,
                    commitId: tag.commitId,
                  });
                }}
                title={`Click to jump to ${tag.name} · Double-click to preview tree · Right-click for actions`}
                className="flex items-center justify-between gap-2 h-8 px-3 text-xs text-[var(--text-primary)]/85 hover:bg-[var(--surface-elevated)]/70 cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="font-mono text-[12px] truncate">{tag.name}</span>
                </div>
                <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)] shrink-0">
                  {tag.commitId.slice(0, 7)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* STASHES */}
      <SectionHeader
        title="Stashes"
        count={stashes.length}
        open={sections.stashes}
        onToggle={() => toggle('stashes')}
        icon={<Archive className="w-3.5 h-3.5" />}
      />
      {sections.stashes && (
        <div className="pb-4">
          {stashes.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-[var(--text-muted)]">No stashed changes.</p>
          ) : (
            stashes.map((st) => {
              const isSelected = selectedStashId === st.id;
              return (
                <div
                  key={st.id}
                  onClick={() => onSelectStash(st.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const pos = clampMenuPos(e.clientX, e.clientY, 200);
                    setContextMenu({
                      kind: 'stash',
                      x: pos.x,
                      y: pos.y,
                      stashId: st.id,
                      stashLabel: `stash@{${st.index}}`,
                    });
                  }}
                  title="Click to inspect · Right-click to pop, apply, or drop"
                  className={`flex items-center justify-between gap-1.5 h-8 px-3 text-xs cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-teal-600/14 text-[var(--text-primary)]'
                      : 'text-[var(--text-primary)]/85 hover:bg-[var(--surface-elevated)]/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Archive className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">{st.message}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* GitKraken-Style Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-64 py-1.5 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl text-xs text-[var(--text-primary)]"
        >
          {contextMenu.kind === 'local-branch' && (() => {
            const { branchName, commitId } = contextMenu;
            const isCurrent = currentBranch === branchName;
            const isSolo = soloBranches.has(branchName);
            const isHidden = hiddenBranches.has(branchName);
            return (
              <>
                <MenuItem
                  label={`Browse repository at ${branchName}`}
                  accent
                  onClick={() => {
                    onBrowseSnapshot({ kind: 'branch', name: branchName });
                    closeMenu();
                  }}
                />
                {isCurrent ? (
                  <>
                    <MenuItem
                      label="Pull (fast-forward if possible)"
                      onClick={() => {
                        onPull();
                        closeMenu();
                      }}
                    />
                    <MenuItem
                      label="Push"
                      onClick={() => {
                        onPush();
                        closeMenu();
                      }}
                    />
                  </>
                ) : (
                  <>
                    <MenuItem
                      label={`Checkout ${branchName}`}
                      onClick={() => {
                        onCheckoutBranch(branchName);
                        closeMenu();
                      }}
                    />
                    {currentBranch && (
                      <>
                        <MenuItem
                          label={`Merge ${branchName} into ${currentBranch}`}
                          onClick={() => {
                            onMergeBranch(branchName);
                            closeMenu();
                          }}
                        />
                        <MenuItem
                          label={`Rebase ${currentBranch} onto ${branchName}`}
                          onClick={() => {
                            onRebaseBranch(branchName);
                            closeMenu();
                          }}
                        />
                      </>
                    )}
                  </>
                )}

                <MenuDivider />

                <MenuItem
                  label="Create branch here"
                  onClick={() => {
                    onCreateBranch(commitId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Create tag here"
                  onClick={() => {
                    onCreateTagAt(commitId);
                    closeMenu();
                  }}
                />

                {/* Nested Reset Submenu */}
                <div
                  className="relative"
                  onMouseEnter={() => setResetSubmenuOpen(true)}
                  onMouseLeave={() => setResetSubmenuOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => setResetSubmenuOpen((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
                  >
                    <span className="truncate">
                      Reset {currentBranch ?? 'HEAD'} to this commit
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </button>
                  {resetSubmenuOpen && (
                    <div className="absolute left-full top-0 ml-0.5 w-48 py-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl z-50">
                      <MenuItem
                        label="Soft — keep staged changes"
                        onClick={() => {
                          onResetToCommit(commitId, 'soft');
                          closeMenu();
                        }}
                      />
                      <MenuItem
                        label="Mixed — keep working tree"
                        onClick={() => {
                          onResetToCommit(commitId, 'mixed');
                          closeMenu();
                        }}
                      />
                      <MenuItem
                        label="Hard — discard all changes"
                        danger
                        onClick={() => {
                          onResetToCommit(commitId, 'hard');
                          closeMenu();
                        }}
                      />
                    </div>
                  )}
                </div>

                <MenuItem
                  label="Edit commit message"
                  onClick={() => {
                    onEditCommitMessage(commitId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Revert commit"
                  onClick={() => {
                    onRevertCommit(commitId);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label={`Rename ${branchName}`}
                  onClick={() => {
                    onRenameBranch(branchName);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={`Delete ${branchName}`}
                  danger
                  disabled={isCurrent}
                  onClick={() => {
                    if (!isCurrent) onDeleteBranch(branchName);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label="Copy branch name"
                  onClick={() => {
                    onCopyText(branchName, `branch name '${branchName}'`);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Copy commit SHA"
                  onClick={() => {
                    onCopyText(commitId, `commit SHA ${commitId.slice(0, 7)}`);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label={isHidden ? 'Unhide' : 'Hide'}
                  onClick={() => {
                    onToggleHideBranch(branchName);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={isSolo ? 'Unsolo' : 'Solo'}
                  onClick={() => {
                    onToggleSoloBranch(branchName);
                    closeMenu();
                  }}
                />
              </>
            );
          })()}

          {contextMenu.kind === 'remote-branch' && (() => {
            const { fullName, commitId } = contextMenu;
            const isSolo = soloBranches.has(fullName);
            const isHidden = hiddenBranches.has(fullName);
            return (
              <>
                <MenuItem
                  label={`Browse repository at ${fullName}`}
                  accent
                  onClick={() => {
                    onBrowseSnapshot({ kind: 'remote', fullName });
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={`Checkout ${fullName}`}
                  onClick={() => {
                    onCheckoutBranch(fullName);
                    closeMenu();
                  }}
                />
                {currentBranch && (
                  <>
                    <MenuItem
                      label={`Merge ${fullName} into ${currentBranch}`}
                      onClick={() => {
                        onMergeBranch(fullName);
                        closeMenu();
                      }}
                    />
                    <MenuItem
                      label={`Rebase ${currentBranch} onto ${fullName}`}
                      onClick={() => {
                        onRebaseBranch(fullName);
                        closeMenu();
                      }}
                    />
                  </>
                )}

                <MenuDivider />

                <MenuItem
                  label="Create branch here"
                  onClick={() => {
                    onCreateBranch(commitId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Create tag here"
                  onClick={() => {
                    onCreateTagAt(commitId);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label="Copy branch name"
                  onClick={() => {
                    onCopyText(fullName, `remote ref '${fullName}'`);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Copy commit SHA"
                  onClick={() => {
                    onCopyText(commitId, `commit SHA ${commitId.slice(0, 7)}`);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label={isHidden ? 'Unhide' : 'Hide'}
                  onClick={() => {
                    onToggleHideBranch(fullName);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={isSolo ? 'Unsolo' : 'Solo'}
                  onClick={() => {
                    onToggleSoloBranch(fullName);
                    closeMenu();
                  }}
                />
              </>
            );
          })()}

          {contextMenu.kind === 'tag' && (() => {
            const { tagName, commitId } = contextMenu;
            return (
              <>
                <MenuItem
                  label={`Browse repository at ${tagName}`}
                  accent
                  onClick={() => {
                    onBrowseSnapshot({ kind: 'tag', name: tagName });
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Checkout tag (detached HEAD)"
                  onClick={() => {
                    onCheckoutCommit(commitId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Create branch here"
                  onClick={() => {
                    onCreateBranch(commitId);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label="Copy tag name"
                  onClick={() => {
                    onCopyText(tagName, `tag '${tagName}'`);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Copy commit SHA"
                  onClick={() => {
                    onCopyText(commitId, `commit SHA ${commitId.slice(0, 7)}`);
                    closeMenu();
                  }}
                />

                <MenuDivider />

                <MenuItem
                  label={`Delete tag ${tagName}`}
                  danger
                  onClick={() => {
                    onDeleteTag(tagName);
                    closeMenu();
                  }}
                />
              </>
            );
          })()}

          {contextMenu.kind === 'stash' && (() => {
            const { stashId, stashLabel } = contextMenu;
            return (
              <>
                <MenuItem
                  label={`Inspect ${stashLabel}`}
                  onClick={() => {
                    onSelectStash(stashId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Pop stash"
                  onClick={() => {
                    onPopStash(stashId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label="Apply stash"
                  onClick={() => {
                    onApplyStash(stashId);
                    closeMenu();
                  }}
                />
                <MenuDivider />
                <MenuItem
                  label={`Drop ${stashLabel}`}
                  danger
                  onClick={() => {
                    onDropStash(stashId);
                    closeMenu();
                  }}
                />
              </>
            );
          })()}

          {contextMenu.kind === 'pr' && (() => {
            const { prId, sourceBranch } = contextMenu;
            return (
              <>
                <MenuItem
                  label={`Inspect Pull Request #${prId}`}
                  onClick={() => {
                    onSelectPr(prId);
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={`Browse repository at ${sourceBranch}`}
                  accent
                  onClick={() => {
                    onBrowseSnapshot({ kind: 'branch', name: sourceBranch });
                    closeMenu();
                  }}
                />
                <MenuItem
                  label={`Checkout ${sourceBranch}`}
                  onClick={() => {
                    onCheckoutBranch(sourceBranch);
                    closeMenu();
                  }}
                />
                <MenuDivider />
                <MenuItem
                  label="Copy source branch name"
                  onClick={() => {
                    onCopyText(sourceBranch, `branch '${sourceBranch}'`);
                    closeMenu();
                  }}
                />
              </>
            );
          })()}
        </div>
      )}
    </aside>
  );
});

interface MenuItemProps {
  label: string;
  onClick: () => void;
  danger?: boolean;
  accent?: boolean;
  disabled?: boolean;
}

const MenuItem: React.FC<MenuItemProps> = ({ label, onClick, danger, accent, disabled }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`w-full px-3.5 py-1.5 text-left truncate transition-colors ${
      disabled
        ? 'opacity-40 cursor-not-allowed text-[var(--text-muted)]'
        : danger
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/12'
          : accent
            ? 'text-teal-600 dark:text-teal-400 font-medium hover:bg-teal-500/12'
            : 'text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
    }`}
  >
    {label}
  </button>
);

const MenuDivider: React.FC = () => (
  <div className="my-1 border-t border-[var(--border-subtle)]" />
);

interface SectionHeaderProps {
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  action?: React.ReactNode;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  count,
  open,
  onToggle,
  icon,
  action,
}) => (
  <div
    onClick={onToggle}
    role="button"
    tabIndex={0}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onToggle();
      }
    }}
    className="flex items-center justify-between h-8 px-2.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer border-t border-[var(--border-subtle)] first:border-t-0"
  >
    <div className="flex items-center gap-1.5 min-w-0">
      {open ? (
        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <ChevronRight className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="shrink-0 opacity-75">{icon}</span>
      <span className="truncate">{title}</span>
      <span className="font-mono text-[11px] font-normal tabular-nums opacity-70">{count}</span>
    </div>
    {action}
  </div>
);
