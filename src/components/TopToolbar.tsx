import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FolderGit2,
  FolderTree,
  GitBranchPlus,
  Archive,
  ArchiveRestore,
  Undo2,
  Redo2,
  Terminal,
  Search,
  Sun,
  Moon,
  Plus,
  X,
  Command,
  RefreshCw,
  Cloud,
  Settings,
  HardDrive,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import { RepoState } from '../git/types';
import { getAheadBehind, getWorkingChanges } from '../git/engine';

interface TopToolbarProps {
  repos: RepoState[];
  activeRepo?: RepoState;
  onSelectRepo: (id: string) => void;
  onCloseRepo: (id: string) => void;
  onCloseOtherRepos: (keepId: string) => void;
  onRefreshRepo: (id: string) => void;
  onCopyRepoPath: (repo: RepoState) => void;
  onOpenRepoModal: () => void;
  onOpenIntegrations: () => void;
  settingsOpen: boolean;
  onOpenSettings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFetch: () => void;
  onPull: () => void;
  onPush: () => void;
  onNewBranch: () => void;
  onStash: () => void;
  onPopStash: () => void;
  onOpenPalette: () => void;
  terminalOpen: boolean;
  onToggleTerminal: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  hasWipChanges: boolean;
  snapshotOpen: boolean;
  onToggleSnapshot: () => void;
  nativeBusy?: boolean;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repos,
  activeRepo,
  onSelectRepo,
  onCloseRepo,
  onCloseOtherRepos,
  onRefreshRepo,
  onCopyRepoPath,
  onOpenRepoModal,
  onOpenIntegrations,
  settingsOpen,
  onOpenSettings,
  onUndo,
  onRedo,
  onFetch,
  onPull,
  onPush,
  onNewBranch,
  onStash,
  onPopStash,
  onOpenPalette,
  terminalOpen,
  onToggleTerminal,
  isDark,
  onToggleTheme,
  searchQuery,
  onSearchChange,
  hasWipChanges,
  snapshotOpen,
  onToggleSnapshot,
  nativeBusy = false,
}) => {
  const activeBranch = activeRepo?.head.type === 'branch' ? activeRepo.head.ref : null;
  const { ahead, behind } =
    activeRepo && activeBranch ? getAheadBehind(activeRepo, activeBranch) : { ahead: 0, behind: 0 };
  const pendingFetchCount = activeRepo?.pendingRemoteCommits.length ?? 0;

  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; repo: RepoState } | null>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!tabMenu) return;
    const close = (e: MouseEvent) => {
      if (tabMenuRef.current && !tabMenuRef.current.contains(e.target as Node)) {
        setTabMenu(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabMenu(null);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onEsc);
    };
  }, [tabMenu]);

  return (
    <header className="shrink-0 select-none bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)] text-[var(--text-primary)]">
      {/* Row 1: Brand + Multi-Repo Tab Bar with Dirty Indicators + Global Utilities */}
      <div className="flex items-center justify-between gap-2 h-10 px-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
          {/* Gitdrasil Brand Mark */}
          <div className="flex items-center gap-2 pr-3 mr-1 border-r border-[var(--border-subtle)] shrink-0">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              className="text-teal-600 dark:text-teal-400 shrink-0"
              aria-hidden="true"
            >
              <path
                d="M12 20V5M12 14L6 9.5V6.5M12 14L18 9.5V6.5M12 17.5L8 20.5M12 17.5L16 20.5"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="4.5" r="2" fill="currentColor" />
              <circle cx="6" cy="6" r="1.75" fill="currentColor" />
              <circle cx="18" cy="6" r="1.75" fill="currentColor" />
            </svg>
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Gitdrasil
            </span>
          </div>

          {/* Multi-Repo Tab Bar */}
          <div
            role="tablist"
            aria-label="Open repositories"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
          >
            {repos.length === 0 && (
              <div className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-[var(--surface-panel)] text-[var(--text-primary)] border border-[var(--border-subtle)] whitespace-nowrap shrink-0">
                <FolderGit2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>New Tab</span>
              </div>
            )}

            {repos.map((repo, tabIdx) => {
              const isActive = repo.id === activeRepo?.id;
              const isNative = repo.sourceMode === 'native';
              const changes = getWorkingChanges(repo);
              const dirtyCount = new Set([
                ...changes.staged.map((c) => c.path),
                ...changes.unstaged.map((c) => c.path),
              ]).size;
              const hasConflict = Boolean(repo.mergeState?.inProgress);
              const tabBranch = repo.head.type === 'branch' ? repo.head.ref : repo.head.commitId.slice(0, 7);
              const ab =
                repo.head.type === 'branch'
                  ? getAheadBehind(repo, repo.head.ref)
                  : { ahead: 0, behind: 0 };

              const tabTitle = [
                `${repo.name} (${tabBranch})`,
                isNative && repo.localPath ? `Local disk: ${repo.localPath}` : 'Sandbox workspace',
                hasConflict
                  ? 'Merge conflicts active'
                  : dirtyCount > 0
                    ? `${dirtyCount} uncommitted file${dirtyCount === 1 ? '' : 's'}`
                    : 'Working tree clean',
                tabIdx < 9 ? `Shortcut: Alt+${tabIdx + 1}` : '',
              ]
                .filter(Boolean)
                .join('\n');

              return (
                <div
                  key={repo.id}
                  onClick={() => onSelectRepo(repo.id)}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onCloseRepo(repo.id);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setTabMenu({ x: e.clientX, y: e.clientY, repo });
                  }}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={0}
                  title={tabTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectRepo(repo.id);
                    }
                  }}
                  className={`group relative flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[var(--surface-panel)] text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] border border-transparent'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-1.5 right-1.5 -bottom-[1px] h-[2px] rounded-full bg-teal-500"
                    />
                  )}

                  {isNative ? (
                    <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <FolderGit2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  )}

                  <span className="max-w-[130px] truncate">{repo.name}</span>

                  {isActive && (
                    <span className="hidden xl:inline font-mono text-[10.5px] text-[var(--text-muted)] max-w-[84px] truncate">
                      {tabBranch}
                    </span>
                  )}

                  {/* Dirty / Conflict Indicator */}
                  {hasConflict ? (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10px] font-mono font-semibold text-rose-500 shrink-0"
                      title="Merge conflicts in progress"
                    >
                      <AlertTriangle className="w-3 h-3" />
                    </span>
                  ) : dirtyCount > 0 ? (
                    <span
                      className="inline-flex items-center gap-1 text-[10.5px] font-mono tabular-nums text-amber-500 dark:text-amber-400 shrink-0"
                      title={`${dirtyCount} uncommitted change${dirtyCount === 1 ? '' : 's'}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                      <span>{dirtyCount}</span>
                    </span>
                  ) : null}

                  {/* Remote Ahead/Behind indicator on inactive tabs */}
                  {!isActive && (ab.ahead > 0 || ab.behind > 0) && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)] shrink-0">
                      {ab.ahead > 0 ? `↑${ab.ahead}` : ''}
                      {ab.behind > 0 ? `↓${ab.behind}` : ''}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseRepo(repo.id);
                    }}
                    title={`Close ${repo.name}`}
                    aria-label={`Close ${repo.name}`}
                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-[#2C3549] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 opacity-50 group-hover:opacity-100 transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={onOpenRepoModal}
              title="Open Local Repo, Clone, or Init Sandbox"
              className="flex items-center justify-center w-7 h-7 rounded-md text-slate-500 dark:text-slate-400 hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] transition-colors shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Global Utilities */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenIntegrations}
            className="flex items-center gap-1.5 h-7 px-2 lg:px-2.5 rounded-md text-xs font-medium bg-teal-600/12 dark:bg-teal-500/15 border border-teal-500/40 text-teal-700 dark:text-teal-300 hover:bg-teal-600/20 transition-colors whitespace-nowrap shrink-0"
            title="Connect GitHub, GitLab, Bitbucket & AI Assistant"
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Integrations &amp; AI</span>
          </button>

          <button
            type="button"
            onClick={onOpenPalette}
            className="flex items-center gap-1.5 h-7 px-2 lg:px-2.5 rounded-md text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#2C3447] hover:border-teal-500/60 transition-colors whitespace-nowrap shrink-0"
            title="Open Command Palette (Ctrl+K)"
          >
            <Command className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden xl:inline">Commands</span>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">⌘K</span>
          </button>

          <button
            type="button"
            onClick={onToggleTerminal}
            className={`flex items-center gap-1.5 h-7 px-2 lg:px-2.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              terminalOpen
                ? 'bg-teal-600/15 border-teal-500/50 text-teal-700 dark:text-teal-300'
                : 'bg-white dark:bg-[#1B202E] border-[#CBD5E1] dark:border-[#2C3447] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
            title="Toggle Integrated Git Terminal (Ctrl+`)"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Terminal</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center justify-center w-7 h-7 rounded-md bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#2C3447] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors shrink-0"
            title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`flex items-center justify-center w-7 h-7 rounded-md border transition-colors shrink-0 ${
              settingsOpen
                ? 'bg-teal-600 border-teal-600 text-white'
                : 'bg-white dark:bg-[#1B202E] border-[#CBD5E1] dark:border-[#2C3447] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
            title="Preferences / Settings (⌘,)"
            aria-label="Open Preferences and Settings"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Git Action Bar (hidden while viewing Preferences or Welcome New Tab) */}
      {activeRepo && !settingsOpen && (
        <div className="flex items-center justify-between gap-2 h-12 px-3 bg-[var(--surface-panel)]">
          {/* Left: Current Repo & Branch Context */}
          <div className="flex items-center gap-1.5 min-w-0 max-w-[180px] xl:max-w-[260px]">
            <span
              className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
              title={activeRepo.localPath || activeRepo.name}
            >
              {activeRepo.name}
            </span>
            <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">/</span>
            <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400 truncate">
              {activeBranch ??
                `detached@${activeRepo.head.type === 'detached' ? activeRepo.head.commitId.slice(0, 7) : ''}`}
            </span>
            {(ahead > 0 || behind > 0) && (
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                {ahead > 0 ? `↑${ahead}` : ''}
                {ahead > 0 && behind > 0 ? ' ' : ''}
                {behind > 0 ? `↓${behind}` : ''}
              </span>
            )}
            {activeRepo.sourceMode === 'native' && (
              <button
                type="button"
                onClick={() => onRefreshRepo(activeRepo.id)}
                disabled={nativeBusy}
                title={`Reload local Git state from ${activeRepo.localPath}`}
                className="p-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/12 transition-colors shrink-0"
                aria-label="Reload local repository from disk"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${nativeBusy ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          {/* Center: Git Action Group */}
          <div className="flex items-center gap-0.5 lg:gap-1 min-w-0 overflow-x-auto no-scrollbar">
            <ToolbarButton
              icon={<Undo2 className="w-4 h-4" />}
              label="Undo"
              disabled={activeRepo.sourceMode === 'native' || activeRepo.undoStack.length === 0}
              onClick={onUndo}
              title={
                activeRepo.sourceMode === 'native'
                  ? 'Use git reflog or reset in local repositories'
                  : activeRepo.undoStack.length > 0
                    ? `Undo: ${activeRepo.undoStack[activeRepo.undoStack.length - 1].label}`
                    : 'Nothing to undo'
              }
            />
            <ToolbarButton
              icon={<Redo2 className="w-4 h-4" />}
              label="Redo"
              disabled={activeRepo.sourceMode === 'native' || activeRepo.redoStack.length === 0}
              onClick={onRedo}
              title={
                activeRepo.sourceMode === 'native'
                  ? 'Not available for native disk repositories'
                  : activeRepo.redoStack.length > 0
                    ? `Redo: ${activeRepo.redoStack[activeRepo.redoStack.length - 1].label}`
                    : 'Nothing to redo'
              }
            />

            <div className="w-px h-6 bg-[#E2E8F0] dark:bg-[#2A3245] mx-1.5 shrink-0" />

            <ToolbarButton
              icon={<RefreshCw className={`w-4 h-4 ${nativeBusy ? 'animate-spin' : ''}`} />}
              label={pendingFetchCount > 0 ? `Fetch (${pendingFetchCount})` : 'Fetch'}
              disabled={nativeBusy}
              onClick={onFetch}
              highlight={pendingFetchCount > 0}
              title="Fetch updates from origin"
            />
            <ToolbarButton
              icon={<ArrowDownToLine className="w-4 h-4" />}
              label={behind > 0 ? `Pull ↓${behind}` : 'Pull'}
              disabled={nativeBusy}
              onClick={onPull}
              highlight={behind > 0}
              title="Pull from upstream branch"
            />
            <ToolbarButton
              icon={<ArrowUpFromLine className="w-4 h-4" />}
              label={ahead > 0 ? `Push ↑${ahead}` : 'Push'}
              disabled={nativeBusy}
              onClick={onPush}
              highlight={ahead > 0}
              title="Push local commits to origin"
            />

            <div className="w-px h-6 bg-[#E2E8F0] dark:bg-[#2A3245] mx-1.5 shrink-0" />

            <ToolbarButton
              icon={<GitBranchPlus className="w-4 h-4" />}
              label="Branch"
              disabled={nativeBusy}
              onClick={onNewBranch}
              title="Create new branch at HEAD"
            />
            <ToolbarButton
              icon={<Archive className="w-4 h-4" />}
              label="Stash"
              disabled={nativeBusy || !hasWipChanges}
              onClick={onStash}
              title="Stash uncommitted changes"
            />
            <ToolbarButton
              icon={<ArchiveRestore className="w-4 h-4" />}
              label={activeRepo.stashes.length > 0 ? `Pop (${activeRepo.stashes.length})` : 'Pop'}
              disabled={nativeBusy || activeRepo.stashes.length === 0}
              onClick={onPopStash}
              title="Pop most recent stash"
            />

            <div className="w-px h-6 bg-[var(--border-subtle)] mx-1.5 shrink-0" />

            <ToolbarButton
              icon={<FolderTree className="w-4 h-4" />}
              label="Browse"
              highlight={snapshotOpen}
              onClick={onToggleSnapshot}
              title="Preview repository files at any branch, tag, or commit"
            />
          </div>

          {/* Right: Commit Graph Search */}
          <div className="relative w-40 lg:w-52 xl:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter commits, SHAs, refs..."
              aria-label="Filter commits, SHAs, and refs"
              className="w-full h-8 pl-8 pr-7 text-xs rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#2C3447] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-teal-500 dark:focus:border-teal-400 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Clear filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tab Right-Click Context Menu */}
      {tabMenu && (
        <div
          ref={tabMenuRef}
          style={{
            left: Math.min(tabMenu.x, window.innerWidth - 210),
            top: Math.min(tabMenu.y, window.innerHeight - 170),
          }}
          className="fixed z-50 w-52 py-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl text-xs"
        >
          <div className="px-3 py-1 text-[10.5px] font-mono text-[var(--text-muted)] border-b border-[var(--border-subtle)] truncate">
            {tabMenu.repo.name}
            {tabMenu.repo.sourceMode === 'native' ? ' · Local Disk' : ' · Sandbox'}
          </div>
          <button
            type="button"
            onClick={() => {
              onRefreshRepo(tabMenu.repo.id);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <RefreshCw className="w-3.5 h-3.5 text-teal-500" />
            <span>{tabMenu.repo.sourceMode === 'native' ? 'Reload from Disk' : 'Fetch Remote'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCopyRepoPath(tabMenu.repo);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>{tabMenu.repo.localPath ? 'Copy Local Path' : 'Copy Remote URL'}</span>
          </button>
          <div className="my-1 border-t border-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() => {
              onCloseRepo(tabMenu.repo.id);
              setTabMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <X className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Close Tab</span>
          </button>
          {repos.length > 1 && (
            <button
              type="button"
              onClick={() => {
                onCloseOtherRepos(tabMenu.repo.id);
                setTabMenu(null);
              }}
              className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              <X className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>Close Other Tabs</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
};

interface ToolbarButtonProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  highlight?: boolean;
  title?: string;
}

const ToolbarButton: React.FC<ToolbarButtonProps> = ({
  icon,
  label,
  onClick,
  disabled,
  highlight,
  title,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-teal-500 ${
        disabled
          ? 'text-slate-400 dark:text-slate-600 cursor-not-allowed opacity-50'
          : highlight
            ? 'bg-teal-600/12 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 hover:bg-teal-600/20 dark:hover:bg-teal-500/25'
            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#242B3D]'
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="tabular-nums">{label}</span>
    </button>
  );
};
