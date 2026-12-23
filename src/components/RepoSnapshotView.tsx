import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  GitBranchPlus,
  GitCommitHorizontal,
  History,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { computeFileDiff, diffTrees } from '../git/diff';
import { getFileHistory, getHeadFiles } from '../git/engine';
import { getHeadCommitId } from '../git/graphLayout';
import { FileStatus, GitCommit, RepoState } from '../git/types';

export type SnapshotRefTarget =
  | { kind: 'working' }
  | { kind: 'branch'; name: string }
  | { kind: 'remote'; fullName: string }
  | { kind: 'tag'; name: string }
  | { kind: 'commit'; commitId: string };

interface RepoSnapshotViewProps {
  repo: RepoState;
  target: SnapshotRefTarget;
  diffFontSize?: 12 | 13 | 14;
  diffLineWrap?: boolean;
  dateFormat?: 'relative' | 'iso';
  onChangeTarget: (next: SnapshotRefTarget) => void;
  onOpenFileHistory: (filePath: string, commitId?: string | null) => void;
  onCheckoutTarget: (target: SnapshotRefTarget) => void;
  onCreateBranchAt: (commitId: string) => void;
  onRestoreFileToWorking: (filePath: string, content: string, stageLabel: string) => void;
  onNotify: (message: string, ok?: boolean) => void;
  onClose: () => void;
}

type PreviewTab = 'source' | 'commit-diff' | 'vs-head';

interface TreeNode {
  name: string;
  path: string;
  isDir: boolean;
  children: TreeNode[];
  lineCount?: number;
  stageStatus?: FileStatus;
  headStatus?: FileStatus;
}

function serializeTarget(t: SnapshotRefTarget): string {
  switch (t.kind) {
    case 'working':
      return 'working:';
    case 'branch':
      return `branch:${t.name}`;
    case 'remote':
      return `remote:${t.fullName}`;
    case 'tag':
      return `tag:${t.name}`;
    case 'commit':
      return `commit:${t.commitId}`;
  }
}

function deserializeTarget(raw: string): SnapshotRefTarget {
  const idx = raw.indexOf(':');
  const kind = idx === -1 ? raw : raw.slice(0, idx);
  const value = idx === -1 ? '' : raw.slice(idx + 1);
  if (kind === 'branch') return { kind: 'branch', name: value };
  if (kind === 'remote') return { kind: 'remote', fullName: value };
  if (kind === 'tag') return { kind: 'tag', name: value };
  if (kind === 'commit') return { kind: 'commit', commitId: value };
  return { kind: 'working' };
}

export function formatSnapshotLabel(repo: RepoState, target: SnapshotRefTarget): string {
  switch (target.kind) {
    case 'working':
      return 'Working Tree';
    case 'branch':
      return target.name;
    case 'remote':
      return target.fullName;
    case 'tag':
      return `tag ${target.name}`;
    case 'commit': {
      const c = repo.commits[target.commitId];
      return c ? c.shortId : target.commitId.slice(0, 7);
    }
  }
}

function formatDate(timestamp: number, mode: 'relative' | 'iso'): string {
  if (mode === 'iso') {
    const d = new Date(timestamp);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatBytes(text: string): string {
  const bytes = new Blob([text]).size;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function buildFileTree(
  filePaths: string[],
  filesMap: Record<string, string>,
  stageStatusMap: Map<string, FileStatus>,
  headStatusMap: Map<string, FileStatus>
): TreeNode[] {
  const root: TreeNode = { name: '', path: '', isDir: true, children: [] };

  for (const fullPath of filePaths) {
    const parts = fullPath.split('/');
    let curr = root;
    let accum = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      accum = accum ? `${accum}/${part}` : part;
      const isLast = i === parts.length - 1;

      if (isLast) {
        const content = filesMap[fullPath] ?? '';
        curr.children.push({
          name: part,
          path: fullPath,
          isDir: false,
          children: [],
          lineCount: content === '' ? 0 : content.split('\n').length,
          stageStatus: stageStatusMap.get(fullPath),
          headStatus: headStatusMap.get(fullPath),
        });
      } else {
        let dir = curr.children.find((n) => n.isDir && n.name === part);
        if (!dir) {
          dir = { name: part, path: accum, isDir: true, children: [] };
          curr.children.push(dir);
        }
        curr = dir;
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.isDir) sortNodes(n.children);
    }
    return nodes;
  };

  return sortNodes(root.children);
}

export const RepoSnapshotView: React.FC<RepoSnapshotViewProps> = ({
  repo,
  target,
  diffFontSize = 12,
  diffLineWrap = false,
  dateFormat = 'relative',
  onChangeTarget,
  onOpenFileHistory,
  onCheckoutTarget,
  onCreateBranchAt,
  onRestoreFileToWorking,
  onNotify,
  onClose,
}) => {
  const [treeFilter, setTreeFilter] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(new Set());
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('source');
  const [copiedFile, setCopiedFile] = useState(false);
  const [fileMenu, setFileMenu] = useState<{ x: number; y: number; path: string } | null>(null);

  // Close file context menu on outside click or Escape
  useEffect(() => {
    if (!fileMenu) return;
    const onDismiss = () => setFileMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileMenu(null);
    };
    window.addEventListener('click', onDismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', onDismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [fileMenu]);

  // Resolve target -> commit + filesystem snapshot
  const resolved = useMemo<{
    commit: GitCommit | null;
    files: Record<string, string>;
    parentFiles: Record<string, string>;
    label: string;
    isWorking: boolean;
  }>(() => {
    if (target.kind === 'working') {
      const headId = getHeadCommitId(repo);
      const headCommit = headId ? repo.commits[headId] ?? null : null;
      return {
        commit: headCommit,
        files: repo.workingTree,
        parentFiles: headCommit?.files ?? {},
        label: 'Working Tree',
        isWorking: true,
      };
    }

    let commitId: string | null = null;
    if (target.kind === 'branch') {
      commitId = repo.branches[target.name]?.commitId ?? null;
    } else if (target.kind === 'remote') {
      commitId = repo.remoteBranches[target.fullName]?.commitId ?? null;
    } else if (target.kind === 'tag') {
      commitId = repo.tags[target.name]?.commitId ?? null;
    } else if (target.kind === 'commit') {
      commitId = target.commitId;
    }

    const commit = commitId ? repo.commits[commitId] ?? null : null;
    const parentId = commit?.parents[0];
    const parentFiles = parentId && repo.commits[parentId] ? repo.commits[parentId].files : {};

    return {
      commit,
      files: commit?.files ?? {},
      parentFiles,
      label: formatSnapshotLabel(repo, target),
      isWorking: false,
    };
  }, [repo, target]);

  const headFiles = useMemo(() => getHeadFiles(repo), [repo]);

  // Diff vs parent (or HEAD for working tree) & diff vs HEAD
  const stageChanges = useMemo(
    () => diffTrees(resolved.parentFiles, resolved.files),
    [resolved.parentFiles, resolved.files]
  );
  const vsHeadChanges = useMemo(
    () => diffTrees(headFiles, resolved.files),
    [headFiles, resolved.files]
  );

  const stageStatusMap = useMemo(() => {
    const m = new Map<string, FileStatus>();
    for (const ch of stageChanges) m.set(ch.path, ch.status);
    return m;
  }, [stageChanges]);

  const headStatusMap = useMemo(() => {
    const m = new Map<string, FileStatus>();
    for (const ch of vsHeadChanges) m.set(ch.path, ch.status);
    return m;
  }, [vsHeadChanges]);

  const allPaths = useMemo(() => Object.keys(resolved.files).sort(), [resolved.files]);

  const filteredPaths = useMemo(() => {
    const q = treeFilter.trim().toLowerCase();
    return allPaths.filter((p) => {
      if (onlyChanged && !stageStatusMap.has(p) && !headStatusMap.has(p)) {
        return false;
      }
      if (q && !p.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allPaths, treeFilter, onlyChanged, stageStatusMap, headStatusMap]);

  const treeNodes = useMemo(
    () => buildFileTree(filteredPaths, resolved.files, stageStatusMap, headStatusMap),
    [filteredPaths, resolved.files, stageStatusMap, headStatusMap]
  );

  // Keep selectedFile valid when switching between stages
  useEffect(() => {
    if (selectedFile && Object.prototype.hasOwnProperty.call(resolved.files, selectedFile)) {
      return;
    }
    // Prefer a README or first changed file, otherwise first file alphabetically
    const preferred =
      stageChanges.find((c) => Object.prototype.hasOwnProperty.call(resolved.files, c.path))?.path ||
      allPaths.find((p) => p.toLowerCase() === 'readme.md') ||
      allPaths[0] ||
      null;
    setSelectedFile(preferred);
  }, [resolved.files, allPaths, stageChanges, selectedFile]);

  const selectedContent = selectedFile ? resolved.files[selectedFile] ?? '' : '';
  const selectedLines = useMemo(
    () => (selectedContent === '' ? [] : selectedContent.split('\n')),
    [selectedContent]
  );

  const selectedFileHistory = useMemo(
    () => (selectedFile ? getFileHistory(repo, selectedFile) : null),
    [repo, selectedFile]
  );

  const activeDiff = useMemo(() => {
    if (!selectedFile || previewTab === 'source') return null;
    if (previewTab === 'commit-diff') {
      const oldC = resolved.parentFiles[selectedFile] ?? '';
      const newC = selectedContent;
      if (oldC === newC) return null;
      const status: FileStatus =
        !Object.prototype.hasOwnProperty.call(resolved.parentFiles, selectedFile)
          ? 'added'
          : 'modified';
      return computeFileDiff(selectedFile, oldC, newC, status, 3);
    }
    const headC = headFiles[selectedFile] ?? '';
    const newC = selectedContent;
    if (headC === newC) return null;
    const status: FileStatus =
      !Object.prototype.hasOwnProperty.call(headFiles, selectedFile) ? 'added' : 'modified';
    return computeFileDiff(selectedFile, headC, newC, status, 3);
  }, [selectedFile, previewTab, resolved.parentFiles, selectedContent, headFiles]);

  const totalLinesInSnapshot = useMemo(
    () =>
      allPaths.reduce((sum, p) => {
        const text = resolved.files[p] ?? '';
        return sum + (text === '' ? 0 : text.split('\n').length);
      }, 0),
    [allPaths, resolved.files]
  );

  // Sorted stage dropdown options
  const localBranches = useMemo(
    () => Object.values(repo.branches).sort((a, b) => a.name.localeCompare(b.name)),
    [repo.branches]
  );
  const tags = useMemo(
    () => Object.values(repo.tags).sort((a, b) => b.createdAt - a.createdAt),
    [repo.tags]
  );
  const remoteBranches = useMemo(
    () => Object.values(repo.remoteBranches).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [repo.remoteBranches]
  );
  const recentCommits = useMemo(
    () =>
      Object.values(repo.commits)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 30),
    [repo.commits]
  );

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const handleCopyContent = () => {
    if (!selectedFile) return;
    navigator.clipboard?.writeText(selectedContent).catch(() => {});
    setCopiedFile(true);
    window.setTimeout(() => setCopiedFile(false), 1600);
    onNotify(`Copied ${selectedFile} (${resolved.label})`);
  };

  const renderTree = (nodes: TreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      if (node.isDir) {
        const isCollapsed = collapsedDirs.has(node.path) && !treeFilter.trim();
        return (
          <div key={`dir-${node.path}`}>
            <button
              type="button"
              onClick={() => toggleDir(node.path)}
              style={{ paddingLeft: 10 + depth * 14 }}
              className="w-full flex items-center gap-1.5 h-7 pr-2.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]/60 transition-colors"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
              )}
              {isCollapsed ? (
                <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/85" />
              ) : (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-amber-500/85" />
              )}
              <span className="truncate font-mono text-[12px]">{node.name}</span>
            </button>
            {!isCollapsed && renderTree(node.children, depth + 1)}
          </div>
        );
      }

      const isSelected = selectedFile === node.path;
      const badgeLetter =
        node.stageStatus === 'added'
          ? 'A'
          : node.stageStatus === 'modified'
            ? 'M'
            : node.headStatus
              ? 'Δ'
              : null;
      const badgeColor =
        node.stageStatus === 'added'
          ? 'text-emerald-600 dark:text-emerald-400'
          : node.stageStatus === 'modified'
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-sky-600 dark:text-sky-400';

      return (
        <button
          key={`file-${node.path}`}
          type="button"
          onClick={() => setSelectedFile(node.path)}
          onContextMenu={(e) => {
            e.preventDefault();
            setSelectedFile(node.path);
            setFileMenu({
              x: Math.min(e.clientX, window.innerWidth - 220),
              y: Math.min(e.clientY, window.innerHeight - 170),
              path: node.path,
            });
          }}
          style={{ paddingLeft: 12 + depth * 14 }}
          className={`w-full flex items-center justify-between gap-2 h-7 pr-2.5 text-xs text-left transition-colors ${
            isSelected
              ? 'bg-teal-600/14 text-[var(--text-primary)] font-medium'
              : 'text-[var(--text-primary)]/85 hover:bg-[var(--surface-elevated)]/60'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <FileCode2
              className={`w-3.5 h-3.5 shrink-0 ${
                isSelected ? 'text-teal-600 dark:text-teal-400' : 'text-[var(--text-muted)]'
              }`}
            />
            <span className="truncate font-mono text-[12px]">{node.name}</span>
          </span>
          <span className="flex items-center gap-1.5 shrink-0 font-mono text-[10.5px] tabular-nums">
            {badgeLetter && (
              <span
                className={`font-semibold ${badgeColor}`}
                title={
                  node.stageStatus
                    ? `${node.stageStatus} in this stage`
                    : 'Differs from current HEAD'
                }
              >
                {badgeLetter}
              </span>
            )}
            <span className="text-[var(--text-muted)]">{node.lineCount}</span>
          </span>
        </button>
      );
    });
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Top Stage Switcher Bar */}
      <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-3 bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>

          <div className="h-4 w-px bg-[var(--border-subtle)] shrink-0" />

          <FolderOpen className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="text-xs font-semibold whitespace-nowrap shrink-0">
            System Snapshot
          </span>

          {/* Interactive Branch / Tag / Commit Stage Selector */}
          <select
            value={serializeTarget(target)}
            onChange={(e) => onChangeTarget(deserializeTarget(e.target.value))}
            aria-label="Choose repository stage (branch, tag, or commit) to preview"
            className="h-7 max-w-[300px] px-2 text-xs font-mono rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500 truncate"
          >
            <option value="working:">Working Tree (Current Uncommitted)</option>
            {localBranches.length > 0 && (
              <optgroup label="Local Branches">
                {localBranches.map((br) => (
                  <option key={br.name} value={`branch:${br.name}`}>
                    branch: {br.name} ({br.commitId.slice(0, 7)})
                  </option>
                ))}
              </optgroup>
            )}
            {tags.length > 0 && (
              <optgroup label="Tags">
                {tags.map((tg) => (
                  <option key={tg.name} value={`tag:${tg.name}`}>
                    tag: {tg.name} ({tg.commitId.slice(0, 7)})
                  </option>
                ))}
              </optgroup>
            )}
            {remoteBranches.length > 0 && (
              <optgroup label="Remote Branches">
                {remoteBranches.map((rbr) => (
                  <option key={rbr.fullName} value={`remote:${rbr.fullName}`}>
                    remote: {rbr.fullName} ({rbr.commitId.slice(0, 7)})
                  </option>
                ))}
              </optgroup>
            )}
            {recentCommits.length > 0 && (
              <optgroup label="Commits">
                {recentCommits.map((c) => (
                  <option key={c.id} value={`commit:${c.id}`}>
                    {c.shortId} — {c.summary.slice(0, 44)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {resolved.commit && (
            <button
              type="button"
              onClick={() => onCreateBranchAt(resolved.commit!.id)}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors whitespace-nowrap"
            >
              <GitBranchPlus className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span className="hidden sm:inline">Branch Here</span>
            </button>
          )}

          {!resolved.isWorking && (
            <button
              type="button"
              onClick={() => onCheckoutTarget(target)}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors whitespace-nowrap"
            >
              {target.kind === 'tag' ? (
                <Tag className="w-3.5 h-3.5" />
              ) : target.kind === 'commit' ? (
                <GitCommitHorizontal className="w-3.5 h-3.5" />
              ) : (
                <GitBranch className="w-3.5 h-3.5" />
              )}
              <span>Checkout Stage</span>
            </button>
          )}
        </div>
      </div>

      {/* Stage Context Strip (Zero-Pill Clean Metadata) */}
      <div className="shrink-0 px-4 py-2 bg-[var(--surface-panel)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold text-teal-600 dark:text-teal-400 shrink-0">
            {resolved.commit ? resolved.commit.shortId : 'WIP'}
          </span>
          <span className="text-[var(--text-muted)]" aria-hidden="true">
            ·
          </span>
          <span className="font-medium text-[var(--text-primary)] truncate">
            {resolved.isWorking
              ? 'Live working tree snapshot'
              : resolved.commit?.summary ?? 'Commit snapshot'}
          </span>
          {resolved.commit && (
            <>
              <span className="text-[var(--text-muted)] hidden md:inline" aria-hidden="true">
                ·
              </span>
              <span className="text-[var(--text-muted)] hidden md:inline whitespace-nowrap">
                {resolved.commit.author.name} · {formatDate(resolved.commit.timestamp, dateFormat)}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
          <span>
            {allPaths.length} file{allPaths.length === 1 ? '' : 's'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{totalLinesInSnapshot.toLocaleString()} lines</span>
          {stageChanges.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-600 dark:text-amber-400">
                {stageChanges.length} changed in stage
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main 2-Pane Split: Left Folder Tree + Right File Preview & History Bridge */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Pane: Repository File Tree at Stage */}
        <div className="w-[272px] shrink-0 flex flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-sidebar)] overflow-hidden">
          <div className="p-2.5 space-y-2 border-b border-[var(--border-subtle)]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={treeFilter}
                onChange={(e) => setTreeFilter(e.target.value)}
                placeholder="Filter files at this stage..."
                aria-label="Filter files in snapshot"
                className="w-full h-7 pl-8 pr-6 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-teal-500"
              />
              {treeFilter && (
                <button
                  type="button"
                  onClick={() => setTreeFilter('')}
                  aria-label="Clear file filter"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center p-0.5 rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setOnlyChanged(false)}
                className={`flex-1 h-6 rounded text-[11px] font-medium transition-colors ${
                  !onlyChanged
                    ? 'bg-[var(--surface-panel)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                All Files ({allPaths.length})
              </button>
              <button
                type="button"
                onClick={() => setOnlyChanged(true)}
                className={`flex-1 h-6 rounded text-[11px] font-medium transition-colors ${
                  onlyChanged
                    ? 'bg-[var(--surface-panel)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Changed ({stageChanges.length})
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-1.5">
            {treeNodes.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                No files match this filter in {resolved.label}.
              </div>
            ) : (
              renderTree(treeNodes)
            )}
          </div>
        </div>

        {/* Right Pane: Selected File Preview + One-Click File History */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[var(--surface-canvas)]">
          {!selectedFile ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <FolderOpen className="w-8 h-8 text-[var(--text-muted)] mb-2 opacity-60" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                Select a file to inspect its snapshot
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Browse any file in {resolved.label} and jump directly into its full Git change history.
              </p>
            </div>
          ) : (
            <>
              {/* File Action Toolbar */}
              <div className="shrink-0 h-11 px-4 flex items-center justify-between gap-3 bg-[var(--surface-panel)] border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="font-mono text-xs font-semibold text-[var(--text-primary)] truncate">
                    {selectedFile}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    · {selectedLines.length} lines · {formatBytes(selectedContent)}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {/* Source / Commit Diff / vs HEAD Switcher */}
                  <div className="flex items-center p-0.5 rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)]">
                    {(
                      [
                        { id: 'source', label: 'Source' },
                        { id: 'commit-diff', label: 'Stage Diff' },
                        { id: 'vs-head', label: 'vs HEAD' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPreviewTab(tab.id)}
                        className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                          previewTab === tab.id
                            ? 'bg-[var(--surface-panel)] text-[var(--text-primary)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Direct File History Trigger */}
                  <button
                    type="button"
                    onClick={() => onOpenFileHistory(selectedFile, resolved.commit?.id ?? null)}
                    className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors whitespace-nowrap"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>
                      File History
                      {selectedFileHistory ? ` (${selectedFileHistory.totalCommits})` : ''}
                    </span>
                  </button>

                  {!resolved.isWorking && (
                    <button
                      type="button"
                      onClick={() =>
                        onRestoreFileToWorking(selectedFile, selectedContent, resolved.label)
                      }
                      title={`Restore ${selectedFile} from ${resolved.label} into your working directory`}
                      className="flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span className="hidden xl:inline">Restore</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCopyContent}
                    title="Copy file content"
                    className="flex items-center justify-center w-7 h-7 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    {copiedFile ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* File Code / Diff Content Viewport */}
              <div
                className="flex-1 overflow-auto font-mono"
                style={{ fontSize: `${diffFontSize}px`, lineHeight: 1.55 }}
              >
                {previewTab === 'source' ? (
                  selectedLines.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                      Empty file at {resolved.label}.
                    </div>
                  ) : (
                    <table className="w-full border-collapse">
                      <tbody>
                        {selectedLines.map((line, i) => (
                          <tr
                            key={i}
                            className="hover:bg-[var(--surface-elevated)]/40"
                          >
                            <td className="w-12 px-3 py-0.5 text-right select-none text-[var(--text-muted)] border-r border-[var(--border-subtle)] tabular-nums">
                              {i + 1}
                            </td>
                            <td
                              className={`px-4 py-0.5 text-[var(--text-primary)] ${
                                diffLineWrap
                                  ? 'whitespace-pre-wrap break-words'
                                  : 'whitespace-pre'
                              }`}
                            >
                              {line || ' '}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                ) : !activeDiff || activeDiff.hunks.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      {previewTab === 'commit-diff'
                        ? `No changes to ${selectedFile} in this stage compared to its parent commit.`
                        : `${selectedFile} in ${resolved.label} is identical to current HEAD.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenFileHistory(selectedFile, resolved.commit?.id ?? null)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>View complete history of changes for {selectedFile}</span>
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {activeDiff.hunks.map((hunk, hIdx) => (
                      <div key={hIdx}>
                        <div
                          className="px-4 py-1 text-[11px] text-teal-700 dark:text-teal-300"
                          style={{ backgroundColor: 'var(--diff-hunk-bg)' }}
                        >
                          {hunk.header}
                        </div>
                        <table className="w-full border-collapse">
                          <tbody>
                            {hunk.lines.map((l, lIdx) => {
                              const rowBg =
                                l.type === 'add'
                                  ? 'var(--diff-add-bg)'
                                  : l.type === 'delete'
                                    ? 'var(--diff-del-bg)'
                                    : undefined;
                              const sign =
                                l.type === 'add' ? '+' : l.type === 'delete' ? '-' : ' ';
                              return (
                                <tr key={lIdx} style={{ backgroundColor: rowBg }}>
                                  <td className="w-10 px-2 py-0.5 text-right select-none text-[var(--text-muted)] tabular-nums">
                                    {l.oldLineNo ?? ''}
                                  </td>
                                  <td className="w-10 px-2 py-0.5 text-right select-none text-[var(--text-muted)] border-r border-[var(--border-subtle)] tabular-nums">
                                    {l.newLineNo ?? ''}
                                  </td>
                                  <td
                                    className={`w-6 text-center select-none font-bold ${
                                      l.type === 'add'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : l.type === 'delete'
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : 'text-[var(--text-muted)]'
                                    }`}
                                  >
                                    {sign}
                                  </td>
                                  <td
                                    className={`pr-4 py-0.5 text-[var(--text-primary)] ${
                                      diffLineWrap
                                        ? 'whitespace-pre-wrap break-words'
                                        : 'whitespace-pre'
                                    }`}
                                  >
                                    {l.content || ' '}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quiet File History Summary Strip at Bottom */}
              {selectedFileHistory && (
                <div className="shrink-0 h-9 px-4 bg-[var(--surface-panel)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2 min-w-0 text-[var(--text-muted)] truncate">
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {selectedFileHistory.totalCommits} revision
                      {selectedFileHistory.totalCommits === 1 ? '' : 's'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        +{selectedFileHistory.totalAdditions}
                      </span>{' '}
                      <span className="text-rose-600 dark:text-rose-400">
                        -{selectedFileHistory.totalDeletions}
                      </span>
                    </span>
                    {selectedFileHistory.entries[0] && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">
                          Latest: {selectedFileHistory.entries[0].commit.summary} (
                          {selectedFileHistory.entries[0].commit.author.name})
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenFileHistory(selectedFile, resolved.commit?.id ?? null)}
                    className="text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    Inspect full file history →
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Right-Click Context Menu on File Tree Items */}
      {fileMenu && (
        <div
          style={{ left: fileMenu.x, top: fileMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-52 py-1 rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl text-xs"
        >
          <button
            type="button"
            onClick={() => {
              setSelectedFile(fileMenu.path);
              setPreviewTab('source');
              setFileMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
          >
            Preview file at this stage
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenFileHistory(fileMenu.path, resolved.commit?.id ?? null);
              setFileMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors font-medium"
          >
            View file history of changes
          </button>
          <div className="my-1 border-t border-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(fileMenu.path).catch(() => {});
              onNotify(`Copied path ${fileMenu.path}`);
              setFileMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
          >
            Copy file path
          </button>
          {!resolved.isWorking && (
            <button
              type="button"
              onClick={() => {
                onRestoreFileToWorking(
                  fileMenu.path,
                  resolved.files[fileMenu.path] ?? '',
                  resolved.label
                );
                setFileMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
            >
              Restore file to working tree
            </button>
          )}
        </div>
      )}
    </div>
  );
};
