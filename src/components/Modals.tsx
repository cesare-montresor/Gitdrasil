import React, { useEffect, useRef, useState } from 'react';
import {
  Command,
  FolderGit2,
  FolderUp,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  Plus,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { RepoState } from '../git/types';

/* -------------------------------------------------------------------------- */
/* 1. Prompt Input Modal (Create Branch / Create Tag / Stash Message)         */
/* -------------------------------------------------------------------------- */
export interface PromptModalConfig {
  kind: 'branch' | 'tag' | 'stash' | 'rename-branch' | 'edit-commit';
  title: string;
  subtitle?: string;
  placeholder: string;
  confirmLabel: string;
  commitId?: string;
  branchName?: string;
  defaultValue?: string;
}

export const PromptModal: React.FC<{
  config: PromptModalConfig | null;
  onClose: () => void;
  onConfirm: (value: string) => void;
}> = ({ config, onClose, onConfirm }) => {
  const [val, setVal] = useState('');

  useEffect(() => {
    setVal(config?.defaultValue ?? '');
  }, [config]);

  if (!config) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!val.trim() && config.kind !== 'stash') return;
    onConfirm(val.trim());
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl p-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {config.kind === 'branch' || config.kind === 'rename-branch' ? (
              <GitBranchPlus className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            ) : config.kind === 'tag' ? (
              <Tag className="w-4 h-4 text-amber-500" />
            ) : (
              <GitBranch className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            )}
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {config.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {config.subtitle && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
            {config.subtitle}
          </p>
        )}

        <input
          type="text"
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={config.placeholder}
          className="mt-4 w-full h-9 px-3 text-xs font-mono rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
        />

        <div className="flex items-center justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252C3E]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!val.trim() && config.kind !== 'stash'}
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white transition-colors"
          >
            {config.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Repository Manager Modal (Init Blank, Import Local Folder, Reset Demos) */
/* -------------------------------------------------------------------------- */
export const RepoManagerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreateBlank: (name: string) => void;
  onImportFolder: (name: string, files: Record<string, string>) => void;
  onResetDemos: () => void;
}> = ({ open, onClose, onCreateBlank, onImportFolder, onResetDemos }) => {
  const [repoName, setRepoName] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleInit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoName.trim()) return;
    onCreateBlank(repoName.trim());
    setRepoName('');
    onClose();
  };

  const handleFolderSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setImportBusy(true);
    setImportError('');
    try {
      const files: Record<string, string> = {};
      const firstRel = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const rootFolder = firstRel.split('/')[0] || 'imported-repo';

      const maxFiles = 60;
      let count = 0;
      for (const file of Array.from(fileList)) {
        if (count >= maxFiles) break;
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const stripped = rel.includes('/') ? rel.slice(rel.indexOf('/') + 1) : rel;
        if (
          stripped.startsWith('.git/') ||
          stripped.includes('node_modules/') ||
          file.size > 180_000
        ) {
          continue;
        }
        const text = await file.text();
        if (!text.includes('\u0000')) {
          files[stripped] = text;
          count++;
        }
      }

      if (Object.keys(files).length === 0) {
        setImportError('No readable text source files found in the selected folder.');
      } else {
        onImportFolder(rootFolder, files);
        onClose();
      }
    } catch {
      setImportError('Unable to read files from the selected folder.');
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-lg bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#343E54] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#2A3245] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderGit2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Open or Create Repository
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Initialize New Local Repo */}
          <form onSubmit={handleInit} className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Initialize New Local Repository
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                placeholder="e.g. photon-router"
                className="flex-1 h-9 px-3 text-xs font-mono rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
              />
              <button
                type="submit"
                disabled={!repoName.trim()}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Init Repo</span>
              </button>
            </div>
          </form>

          {/* Import Local Directory */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#262E40] space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Import Local Project Folder
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Load up to 60 text/code files directly from your computer into an interactive Git workspace (stays 100% local in your browser).
            </p>
            <input
              ref={folderInputRef}
              type="file"
              {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              multiple
              onChange={handleFolderSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={importBusy}
              onClick={() => folderInputRef.current?.click()}
              className="flex items-center gap-2 h-9 px-3.5 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#343E54] bg-[#F8FAFC] dark:bg-[#151924] text-slate-800 dark:text-slate-100 hover:border-teal-500/70 transition-colors"
            >
              <FolderUp className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>{importBusy ? 'Reading folder...' : 'Choose Folder from Disk'}</span>
            </button>
            {importError && <p className="text-xs text-rose-500">{importError}</p>}
          </div>

          {/* Reset Demo Workspaces */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#262E40] flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Restore Sample Repositories
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reset <span className="font-mono">gitdrasil-core</span> and <span className="font-mono">atlas-ui</span> to their initial state.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onResetDemos();
                onClose();
              }}
              className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/12 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Demos</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Command Palette (Ctrl+K / Cmd+K)                                        */
/* -------------------------------------------------------------------------- */
export interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  group: string;
  action: () => void;
}

export const CommandPaletteModal: React.FC<{
  open: boolean;
  repo: RepoState;
  commands: PaletteCommand[];
  onClose: () => void;
}> = ({ open, repo, commands, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? commands.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          (c.detail?.toLowerCase().includes(q) ?? false) ||
          c.group.toLowerCase().includes(q)
      )
    : commands;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].action();
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-20 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-lg bg-white dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#343E54] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-3.5 h-11 border-b border-[#E2E8F0] dark:border-[#2A3245]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Run Git command in ${repo.name}...`}
            className="flex-1 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <span className="font-mono text-[10px] text-slate-400">ESC</span>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          ) : (
            filtered.slice(0, 18).map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  cmd.action();
                  onClose();
                }}
                className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                  idx === activeIndex
                    ? 'bg-teal-600/14 text-slate-900 dark:text-slate-50'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {cmd.group === 'Checkout Branch' ? (
                    <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  ) : cmd.group === 'Merge Branch' ? (
                    <GitMerge className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  ) : (
                    <Command className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="font-medium truncate">{cmd.label}</span>
                  {cmd.detail && (
                    <span className="font-mono text-[11px] text-slate-400 truncate">
                      {cmd.detail}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">{cmd.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
