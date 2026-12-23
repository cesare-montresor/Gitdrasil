import React from 'react';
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
} from 'lucide-react';
import { RepoState } from '../git/types';
import { getAheadBehind } from '../git/engine';

interface TopToolbarProps {
  repos: RepoState[];
  activeRepo: RepoState;
  onSelectRepo: (id: string) => void;
  onCloseRepo: (id: string) => void;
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
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  repos,
  activeRepo,
  onSelectRepo,
  onCloseRepo,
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
}) => {
  const activeBranch = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
  const { ahead, behind } = activeBranch
    ? getAheadBehind(activeRepo, activeBranch)
    : { ahead: 0, behind: 0 };
  const pendingFetchCount = activeRepo.pendingRemoteCommits.length;

  return (
    <header className="shrink-0 select-none bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)] text-[var(--text-primary)]">
      {/* Row 1: Brand + Open Repo Tabs + Global Utilities */}
      <div className="flex items-center justify-between gap-4 h-10 px-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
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

          {/* Repo Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {repos.map((repo) => {
              const isActive = repo.id === activeRepo.id;
              return (
                <div
                  key={repo.id}
                  onClick={() => onSelectRepo(repo.id)}
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectRepo(repo.id);
                    }
                  }}
                  className={`group flex items-center gap-2 h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-[#1E2433] text-slate-900 dark:text-slate-100 border border-[#CBD5E1] dark:border-[#323B4F]'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-[#1C212E] hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <FolderGit2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="max-w-[140px] truncate">{repo.name}</span>
                  {repos.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseRepo(repo.id);
                      }}
                      title={`Close ${repo.name}`}
                      className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-[#2C3549] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 opacity-60 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={onOpenRepoModal}
              title="New, Clone, or Import Local Repository"
              className="flex items-center justify-center w-7 h-7 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-[#212737] hover:text-slate-900 dark:hover:text-slate-100 transition-colors shrink-0"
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
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-teal-600/12 dark:bg-teal-500/15 border border-teal-500/40 text-teal-700 dark:text-teal-300 hover:bg-teal-600/20 transition-colors whitespace-nowrap shrink-0"
            title="Connect GitHub, GitLab, Bitbucket & AI Assistant"
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Integrations &amp; AI</span>
          </button>

          <button
            type="button"
            onClick={onOpenPalette}
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#2C3447] hover:border-teal-500/60 transition-colors whitespace-nowrap shrink-0"
            title="Open Command Palette (Ctrl+K)"
          >
            <Command className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Commands</span>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 ml-1">⌘K</span>
          </button>

          <button
            type="button"
            onClick={onToggleTerminal}
            className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              terminalOpen
                ? 'bg-teal-600/15 border-teal-500/50 text-teal-700 dark:text-teal-300'
                : 'bg-white dark:bg-[#1B202E] border-[#CBD5E1] dark:border-[#2C3447] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
            title="Toggle Integrated Git Terminal (Ctrl+`)"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Terminal</span>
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

      {/* Row 2: GitKraken Action Bar (hidden while viewing Preferences) */}
      {!settingsOpen && (
      <div className="flex items-center justify-between gap-4 h-12 px-3 bg-[var(--surface-panel)]">
        {/* Left: Current Repo & Branch Context */}
        <div className="flex items-center gap-2 min-w-0 max-w-[260px]">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {activeRepo.name}
          </span>
          <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">/</span>
          <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400 truncate">
            {activeBranch ?? `detached@${activeRepo.head.type === 'detached' ? activeRepo.head.commitId.slice(0, 7) : ''}`}
          </span>
          {(ahead > 0 || behind > 0) && (
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              {ahead > 0 ? `↑${ahead}` : ''}
              {ahead > 0 && behind > 0 ? ' ' : ''}
              {behind > 0 ? `↓${behind}` : ''}
            </span>
          )}
        </div>

        {/* Center: Iconic GitKraken Action Group */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <ToolbarButton
            icon={<Undo2 className="w-4 h-4" />}
            label="Undo"
            disabled={activeRepo.undoStack.length === 0}
            onClick={onUndo}
            title={
              activeRepo.undoStack.length > 0
                ? `Undo: ${activeRepo.undoStack[activeRepo.undoStack.length - 1].label}`
                : 'Nothing to undo'
            }
          />
          <ToolbarButton
            icon={<Redo2 className="w-4 h-4" />}
            label="Redo"
            disabled={activeRepo.redoStack.length === 0}
            onClick={onRedo}
            title={
              activeRepo.redoStack.length > 0
                ? `Redo: ${activeRepo.redoStack[activeRepo.redoStack.length - 1].label}`
                : 'Nothing to redo'
            }
          />

          <div className="w-px h-6 bg-[#E2E8F0] dark:bg-[#2A3245] mx-1.5 shrink-0" />

          <ToolbarButton
            icon={<RefreshCw className="w-4 h-4" />}
            label={pendingFetchCount > 0 ? `Fetch (${pendingFetchCount})` : 'Fetch'}
            onClick={onFetch}
            highlight={pendingFetchCount > 0}
            title="Fetch updates from origin"
          />
          <ToolbarButton
            icon={<ArrowDownToLine className="w-4 h-4" />}
            label={behind > 0 ? `Pull ↓${behind}` : 'Pull'}
            onClick={onPull}
            highlight={behind > 0}
            title="Pull from upstream branch"
          />
          <ToolbarButton
            icon={<ArrowUpFromLine className="w-4 h-4" />}
            label={ahead > 0 ? `Push ↑${ahead}` : 'Push'}
            onClick={onPush}
            highlight={ahead > 0}
            title="Push local commits to origin"
          />

          <div className="w-px h-6 bg-[#E2E8F0] dark:bg-[#2A3245] mx-1.5 shrink-0" />

          <ToolbarButton
            icon={<GitBranchPlus className="w-4 h-4" />}
            label="Branch"
            onClick={onNewBranch}
            title="Create new branch at HEAD"
          />
          <ToolbarButton
            icon={<Archive className="w-4 h-4" />}
            label="Stash"
            disabled={!hasWipChanges}
            onClick={onStash}
            title="Stash uncommitted changes"
          />
          <ToolbarButton
            icon={<ArchiveRestore className="w-4 h-4" />}
            label={activeRepo.stashes.length > 0 ? `Pop (${activeRepo.stashes.length})` : 'Pop'}
            disabled={activeRepo.stashes.length === 0}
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
        <div className="relative w-52 lg:w-64 shrink-0">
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
