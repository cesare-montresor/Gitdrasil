import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  Globe,
  Tag,
  Archive,
  GitPullRequest,
  Plus,
  Eye,
  EyeOff,
  Trash2,
  GitMerge,
  RefreshCw,
  Check,
  ArchiveRestore,
} from 'lucide-react';
import { RepoState } from '../git/types';
import { getAheadBehind } from '../git/engine';

interface RepoSidebarProps {
  repo: RepoState;
  soloBranches: Set<string>;
  hiddenBranches: Set<string>;
  selectedPrId: number | null;
  selectedStashId: string | null;
  onCheckoutBranch: (name: string) => void;
  onCreateBranch: () => void;
  onMergeBranch: (sourceBranch: string) => void;
  onRebaseBranch: (ontoBranch: string) => void;
  onDeleteBranch: (name: string) => void;
  onToggleSoloBranch: (refName: string) => void;
  onToggleHideBranch: (refName: string) => void;
  onClearVisibilityFilters: () => void;
  onSelectCommit: (commitId: string) => void;
  onDeleteTag: (name: string) => void;
  onSelectStash: (stashId: string) => void;
  onPopStash: (stashId: string) => void;
  onDropStash: (stashId: string) => void;
  onSelectPr: (prId: number) => void;
  onFetch: () => void;
}

export const RepoSidebar: React.FC<RepoSidebarProps> = ({
  repo,
  soloBranches,
  hiddenBranches,
  selectedPrId,
  selectedStashId,
  onCheckoutBranch,
  onCreateBranch,
  onMergeBranch,
  onRebaseBranch,
  onDeleteBranch,
  onToggleSoloBranch,
  onToggleHideBranch,
  onClearVisibilityFilters,
  onSelectCommit,
  onDeleteTag,
  onSelectStash,
  onPopStash,
  onDropStash,
  onSelectPr,
  onFetch,
}) => {
  const [sections, setSections] = useState({
    local: true,
    remote: true,
    prs: true,
    tags: true,
    stashes: true,
  });

  const toggle = (key: keyof typeof sections) =>
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const currentBranch = repo.head.type === 'branch' ? repo.head.ref : null;
  const localBranches = Object.values(repo.branches).sort((a, b) => {
    if (a.name === repo.defaultBranch) return -1;
    if (b.name === repo.defaultBranch) return 1;
    return a.name.localeCompare(b.name);
  });
  const remoteGroups = Object.values(repo.remoteBranches).reduce<
    Record<string, typeof repo.remoteBranches[string][]>
  >((acc, rbr) => {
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
  const totalRemoteBranches = Object.keys(repo.remoteBranches).length;
  const [expandedRemotes, setExpandedRemotes] = useState<Record<string, boolean>>({});
  const toggleRemoteGroup = (remoteName: string) =>
    setExpandedRemotes((prev) => ({ ...prev, [remoteName]: !(prev[remoteName] ?? true) }));

  const tags = Object.values(repo.tags).sort((a, b) => b.createdAt - a.createdAt);
  const openPrs = repo.pullRequests.filter((p) => p.status === 'open');
  const hasFilterActive = soloBranches.size > 0 || hiddenBranches.size > 0;

  return (
    <aside className="w-[248px] shrink-0 h-full overflow-y-auto select-none bg-[var(--surface-sidebar)] border-r border-[var(--border-subtle)] text-[var(--text-primary)] flex flex-col">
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
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline shrink-0"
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
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#272F42] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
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
                title={
                  isCurrent
                    ? `Current branch: ${br.name}`
                    : `Double-click to checkout '${br.name}' · Drag onto another branch to merge/rebase`
                }
                className={`group flex items-center justify-between gap-1.5 h-8 px-3 text-xs cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-teal-600/12 dark:bg-teal-500/14 text-slate-900 dark:text-slate-50 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#202636]'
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

                <div className="flex items-center gap-1 shrink-0">
                  {(ahead > 0 || behind > 0) && (
                    <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 group-hover:hidden">
                      {ahead > 0 ? `↑${ahead}` : ''}
                      {behind > 0 ? `↓${behind}` : ''}
                    </span>
                  )}

                  {/* Quick hover actions */}
                  <div className="hidden group-hover:flex items-center gap-0.5">
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCheckoutBranch(br.name);
                        }}
                        title={`Checkout ${br.name}`}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-200 dark:bg-[#2A3348] text-slate-800 dark:text-slate-100 hover:bg-teal-600 hover:text-white transition-colors"
                      >
                        Checkout
                      </button>
                    )}
                    {!isCurrent && currentBranch && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMergeBranch(br.name);
                        }}
                        title={`Merge ${br.name} into ${currentBranch}`}
                        className="p-1 rounded hover:bg-slate-300/70 dark:hover:bg-[#313B52] text-slate-600 dark:text-slate-300"
                      >
                        <GitMerge className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (e.altKey || e.shiftKey) {
                          onToggleHideBranch(br.name);
                        } else {
                          onToggleSoloBranch(br.name);
                        }
                      }}
                      title={
                        isSolo
                          ? 'Stop soloing branch (Shift+Click to hide)'
                          : 'Solo branch in graph (Shift+Click to hide)'
                      }
                      className={`p-1 rounded hover:bg-slate-300/70 dark:hover:bg-[#313B52] ${
                        isSolo
                          ? 'text-teal-600 dark:text-teal-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    </button>
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBranch(br.name);
                        }}
                        title={`Delete branch ${br.name}`}
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* REMOTE BRANCHES (Grouped by Remote Origin) */}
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
            className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#272F42] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        }
      />
      {sections.remote && (
        <div className="pb-2">
          {sortedRemoteNames.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-slate-400 dark:text-slate-500">
              No remote branches configured yet.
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
                    className="w-full flex items-center justify-between h-7 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-[#1E2434] transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                      )}
                      <Globe className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="font-mono text-[11.5px] truncate">{remoteName}</span>
                    </div>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                      {branches.length}
                    </span>
                  </button>

                  {isOpen &&
                    branches.map((rbr) => (
                      <div
                        key={rbr.fullName}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/keel-branch', rbr.fullName);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={() => onSelectCommit(rbr.commitId)}
                        onDoubleClick={() => onCheckoutBranch(rbr.fullName)}
                        title={`Double-click to checkout tracking branch for ${rbr.fullName}`}
                        className="group flex items-center justify-between gap-1.5 h-7 pl-7 pr-3 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-[#202636] hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <GitBranch className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                          <span className="truncate font-mono text-[11.5px]">{rbr.name}</span>
                        </div>
                        <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCheckoutBranch(rbr.fullName);
                            }}
                            title={`Checkout ${rbr.fullName}`}
                            className="px-1.5 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-[#2A3348] text-slate-700 dark:text-slate-200 hover:bg-teal-600 hover:text-white"
                          >
                            Checkout
                          </button>
                          {currentBranch && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRebaseBranch(rbr.fullName);
                              }}
                              title={`Rebase ${currentBranch} onto ${rbr.fullName}`}
                              className="px-1.5 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-[#2A3348] text-slate-700 dark:text-slate-200 hover:bg-teal-600 hover:text-white"
                            >
                              Rebase
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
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
            <p className="px-4 py-1.5 text-xs text-slate-400 dark:text-slate-500">
              No open pull requests.
            </p>
          ) : (
            openPrs.map((pr) => {
              const isSelected = selectedPrId === pr.id;
              return (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => onSelectPr(pr.id)}
                  className={`w-full text-left flex flex-col gap-0.5 px-3 py-2 text-xs transition-colors ${
                    isSelected
                      ? 'bg-teal-600/12 dark:bg-teal-500/15 text-slate-900 dark:text-slate-100'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#202636]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                      #{pr.id}
                    </span>
                    <span className="truncate font-medium">{pr.title}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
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
            <p className="px-4 py-1.5 text-xs text-slate-400 dark:text-slate-500">
              No tags created.
            </p>
          ) : (
            tags.map((tag) => (
              <div
                key={tag.name}
                onClick={() => onSelectCommit(tag.commitId)}
                className="group flex items-center justify-between gap-2 h-8 px-3 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#202636] cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Tag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="font-mono text-[12px] truncate">{tag.name}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteTag(tag.name);
                  }}
                  title={`Delete tag ${tag.name}`}
                  className="hidden group-hover:block p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* STASHES */}
      <SectionHeader
        title="Stashes"
        count={repo.stashes.length}
        open={sections.stashes}
        onToggle={() => toggle('stashes')}
        icon={<Archive className="w-3.5 h-3.5" />}
      />
      {sections.stashes && (
        <div className="pb-4">
          {repo.stashes.length === 0 ? (
            <p className="px-4 py-1.5 text-xs text-slate-400 dark:text-slate-500">
              No stashed changes.
            </p>
          ) : (
            repo.stashes.map((st) => {
              const isSelected = selectedStashId === st.id;
              return (
                <div
                  key={st.id}
                  onClick={() => onSelectStash(st.id)}
                  className={`group flex items-center justify-between gap-1.5 h-8 px-3 text-xs cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-teal-600/12 dark:bg-teal-500/15 text-slate-900 dark:text-slate-100'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-[#202636]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Archive className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">{st.message}</span>
                  </div>
                  <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPopStash(st.id);
                      }}
                      title="Pop stash"
                      className="p-1 rounded hover:bg-slate-300/70 dark:hover:bg-[#313B52] text-slate-600 dark:text-slate-300"
                    >
                      <ArchiveRestore className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDropStash(st.id);
                      }}
                      title="Drop stash"
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </aside>
  );
};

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
    className="flex items-center justify-between h-8 px-2.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer border-t border-[#E2E8F0] dark:border-[#212736] first:border-t-0"
  >
    <div className="flex items-center gap-1.5 min-w-0">
      {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
      <span className="shrink-0 opacity-75">{icon}</span>
      <span className="truncate">{title}</span>
      <span className="font-mono text-[11px] font-normal tabular-nums text-slate-400 dark:text-slate-500">
        {count}
      </span>
    </div>
    {action}
  </div>
);
