import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  GitBranchPlus,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  History,
  Minus,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
  Bot,
  Loader2,
} from 'lucide-react';
import { FileChange, FileStatus, RepoState } from '../git/types';
import { diffTrees, computeRawDiff, computeFileDiff } from '../git/diff';
import { getCommitDiff, getProactiveConflictFiles, getWorkingChanges } from '../git/engine';
import { getHeadCommitId } from '../git/graphLayout';
import {
  AiProviderBackend,
  CommitStyle,
  MergeReviewAdviceResponse,
  requestAiCommitMessage,
  requestAiMergeReview,
} from '../lib/apiClient';

export interface ActiveDiffRequest {
  source: 'unstaged' | 'staged' | 'commit' | 'stash' | 'pr' | 'working-file';
  path: string;
  oldContent: string;
  newContent: string;
  status: FileStatus;
  commitId?: string;
  editable?: boolean;
}

interface RightInspectorProps {
  repo: RepoState;
  selectedId: string | null; // '__WIP__' or commit sha
  selectedStashId: string | null;
  selectedPrId: number | null;
  activeDiffPath: string | null;
  aiBackend: AiProviderBackend;
  commitStyle: CommitStyle;
  proactiveConflictDetection?: boolean;
  onOpenAiSettings: () => void;
  onNotify: (msg: string, ok?: boolean) => void;
  onOpenWorkingTree: () => void;
  onBrowseCommit: (commitId: string) => void;
  onOpenDiff: (req: ActiveDiffRequest) => void;
  onOpenFileHistory: (path: string) => void;
  onOpenConflictFile: (path: string) => void;
  onStageFile: (path: string) => void;
  onUnstageFile: (path: string) => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  onDiscardFile: (path: string) => void;
  onCreateFile: (path: string, content: string) => void;
  onDeleteFile: (path: string) => void;
  onCommit: (summary: string, body: string, amend: boolean, autoStage: boolean) => boolean;
  onSelectCommit: (sha: string) => void;
  onCreateBranchAt: (sha: string) => void;
  onCreateTagAt: (sha: string) => void;
  onCherryPick: (sha: string) => void;
  onRevertCommit: (sha: string) => void;
  onCopySha: (sha: string) => void;
  onPopStash: (stashId: string) => void;
  onApplyStash: (stashId: string) => void;
  onDropStash: (stashId: string) => void;
  onMergePr: (prId: number) => void;
}

function StatusGlyph({ status }: { status: FileStatus }) {
  if (status === 'added') {
    return <span className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 w-3.5 text-center shrink-0">A</span>;
  }
  if (status === 'deleted') {
    return <span className="font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400 w-3.5 text-center shrink-0">D</span>;
  }
  return <span className="font-mono text-[11px] font-semibold text-amber-600 dark:text-amber-400 w-3.5 text-center shrink-0">M</span>;
}

export const RightInspector: React.FC<RightInspectorProps> = React.memo(({
  repo,
  selectedId,
  selectedStashId,
  selectedPrId,
  activeDiffPath,
  aiBackend,
  commitStyle,
  proactiveConflictDetection = true,
  onOpenAiSettings,
  onNotify,
  onOpenWorkingTree,
  onBrowseCommit,
  onOpenDiff,
  onOpenFileHistory,
  onOpenConflictFile,
  onStageFile,
  onUnstageFile,
  onStageAll,
  onUnstageAll,
  onDiscardFile,
  onCreateFile,
  onDeleteFile,
  onCommit,
  onSelectCommit,
  onCreateBranchAt,
  onCreateTagAt,
  onCherryPick,
  onRevertCommit,
  onCopySha,
  onPopStash,
  onApplyStash,
  onDropStash,
  onMergePr,
}) => {
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [amend, setAmend] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [commitFileView, setCommitFileView] = useState<'path' | 'tree'>('path');
  const [commitViewAllFiles, setCommitViewAllFiles] = useState(false);
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [generatingCommit, setGeneratingCommit] = useState(false);
  const [reviewingPr, setReviewingPr] = useState(false);
  const [prAdvice, setPrAdvice] = useState<Record<number, MergeReviewAdviceResponse>>({});

  const headCommitId = getHeadCommitId(repo);
  const headCommit = headCommitId ? repo.commits[headCommitId] : null;
  const activeBranch = repo.head.type === 'branch' ? repo.head.ref : 'HEAD';

  // Auto-populate merge commit message when merge conflict is active
  useEffect(() => {
    if (repo.mergeState?.inProgress) {
      setSummary(`Merge branch '${repo.mergeState.sourceBranch}' into ${repo.mergeState.targetBranch}`);
    }
  }, [repo.mergeState?.inProgress, repo.mergeState?.sourceBranch, repo.mergeState?.targetBranch]);

  // Populate summary when toggling Amend
  const handleToggleAmend = (checked: boolean) => {
    setAmend(checked);
    if (checked && headCommit && !summary.trim()) {
      setSummary(headCommit.summary);
      setBody(headCommit.body);
    }
  };

  // --- MODE 1: PULL REQUEST INSPECTOR ---
  if (selectedPrId !== null) {
    const pr = repo.pullRequests.find((p) => p.id === selectedPrId);
    if (pr) {
      const targetId = repo.branches[pr.targetBranch]?.commitId;
      const sourceId = repo.branches[pr.sourceBranch]?.commitId;
      const targetFiles = targetId ? repo.commits[targetId]?.files ?? {} : {};
      const sourceFiles = sourceId ? repo.commits[sourceId]?.files ?? {} : {};
      const changes = diffTrees(targetFiles, sourceFiles);

      return (
        <aside className="w-[360px] shrink-0 h-full flex flex-col bg-[var(--surface-sidebar)] border-l border-[var(--border-subtle)] text-[var(--text-primary)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-400 font-mono">
              <GitPullRequest className="w-3.5 h-3.5" />
              <span>Pull Request #{pr.id}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{pr.status}</span>
            </div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1.5 leading-snug">
              {pr.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              {pr.description}
            </p>
            <div className="mt-3 flex items-center gap-1.5 text-xs font-mono text-slate-700 dark:text-slate-300">
              <span>{pr.sourceBranch}</span>
              <span className="text-slate-400">→</span>
              <span>{pr.targetBranch}</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Opened by {pr.author.name}</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                {pr.checksPassed ? 'Checks passing' : 'Checks pending'}
              </span>
            </div>
            {pr.status === 'open' && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onMergePr(pr.id)}
                  className="flex-1 flex items-center justify-center gap-2 h-9 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>Merge into {pr.targetBranch}</span>
                </button>
                <button
                  type="button"
                  disabled={reviewingPr || changes.length === 0}
                  onClick={async () => {
                    setReviewingPr(true);
                    try {
                      const diffItems = changes.map((c) => {
                        const fd = computeFileDiff(c.path, c.oldContent, c.newContent, c.status, 2);
                        const preview = fd.hunks
                          .map((h) =>
                            [h.header, ...h.lines.map((l) => `${l.type === 'add' ? '+' : l.type === 'delete' ? '-' : ' '}${l.content}`)].join('\n')
                          )
                          .join('\n');
                        return { path: c.path, status: c.status, diffPreview: preview };
                      });
                      const res = await requestAiMergeReview({
                        backend: aiBackend,
                        sourceBranch: pr.sourceBranch,
                        targetBranch: pr.targetBranch,
                        title: pr.title,
                        changes: diffItems,
                      });
                      setPrAdvice((prev) => ({ ...prev, [pr.id]: res }));
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'AI merge review failed.', false);
                    } finally {
                      setReviewingPr(false);
                    }
                  }}
                  title="Get AI merge risk & conflict advice"
                  className="flex items-center justify-center gap-1.5 px-3 h-9 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#343E54] bg-white dark:bg-[#1D2332] text-slate-700 dark:text-slate-200 hover:border-teal-500 transition-colors shrink-0"
                >
                  {reviewingPr ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bot className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  )}
                  <span>AI Advice</span>
                </button>
              </div>
            )}

            {prAdvice[pr.id] && (
              <div className="mt-3 p-3 rounded-md bg-white dark:bg-[#1B2130] border border-[#CBD5E1] dark:border-[#2E374C] text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    AI Merge Review
                  </span>
                  <span
                    className={`font-mono text-[11px] capitalize ${
                      prAdvice[pr.id].riskLevel === 'high'
                        ? 'text-rose-600 dark:text-rose-400'
                        : prAdvice[pr.id].riskLevel === 'medium'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {prAdvice[pr.id].riskLevel} risk
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {prAdvice[pr.id].summary}
                </p>
                {prAdvice[pr.id].checklist.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {prAdvice[pr.id].checklist.slice(0, 3).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2 flex items-center justify-between">
              <span>Changed Files</span>
              <span className="font-mono tabular-nums">{changes.length}</span>
            </div>
            <div className="space-y-0.5">
              {changes.map((ch) => (
                <button
                  key={ch.path}
                  type="button"
                  onClick={() =>
                    onOpenDiff({
                      source: 'pr',
                      path: ch.path,
                      oldContent: ch.oldContent,
                      newContent: ch.newContent,
                      status: ch.status,
                    })
                  }
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs text-left transition-colors ${
                    activeDiffPath === ch.path
                      ? 'bg-teal-600/15 text-slate-900 dark:text-slate-100'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#202636]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusGlyph status={ch.status} />
                    <span className="font-mono text-[12px] truncate">{ch.path}</span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums shrink-0">
                    <span className="text-emerald-600 dark:text-emerald-400">+{ch.additions}</span>{' '}
                    <span className="text-rose-600 dark:text-rose-400">-{ch.deletions}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      );
    }
  }

  // --- MODE 2: STASH INSPECTOR ---
  if (selectedStashId !== null) {
    const stash = repo.stashes.find((s) => s.id === selectedStashId);
    if (stash) {
      const baseFiles = repo.commits[stash.baseCommitId]?.files ?? {};
      const changes = diffTrees(baseFiles, stash.workingFiles);
      return (
        <aside className="w-[360px] shrink-0 h-full flex flex-col bg-[var(--surface-sidebar)] border-l border-[var(--border-subtle)] text-[var(--text-primary)] overflow-hidden">
          <div className="p-4 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs font-mono text-amber-600 dark:text-amber-400">
              <Archive className="w-3.5 h-3.5" />
              <span>stash@{`{${stash.index}}`}</span>
              <span aria-hidden="true">·</span>
              <span>{stash.branchName}</span>
            </div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-1.5">
              {stash.message}
            </h2>
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => onPopStash(stash.id)}
                className="flex-1 flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors"
              >
                <ArchiveRestore className="w-3.5 h-3.5" />
                <span>Pop Stash</span>
              </button>
              <button
                type="button"
                onClick={() => onApplyStash(stash.id)}
                className="px-3 h-8 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#343E54] text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-[#232A3B]"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => onDropStash(stash.id)}
                title="Drop stash"
                className="px-2.5 h-8 rounded-md text-xs border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/12"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-2 flex items-center justify-between">
              <span>Stashed Files</span>
              <span className="font-mono tabular-nums">{changes.length}</span>
            </div>
            {changes.map((ch) => (
              <button
                key={ch.path}
                type="button"
                onClick={() =>
                  onOpenDiff({
                    source: 'stash',
                    path: ch.path,
                    oldContent: ch.oldContent,
                    newContent: ch.newContent,
                    status: ch.status,
                  })
                }
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#202636]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <StatusGlyph status={ch.status} />
                  <span className="font-mono text-[12px] truncate">{ch.path}</span>
                </div>
                <span className="font-mono text-[11px] tabular-nums shrink-0">
                  <span className="text-emerald-600 dark:text-emerald-400">+{ch.additions}</span>{' '}
                  <span className="text-rose-600 dark:text-rose-400">-{ch.deletions}</span>
                </span>
              </button>
            ))}
          </div>
        </aside>
      );
    }
  }

  // --- MODE 3: HISTORICAL COMMIT INSPECTOR ---
  if (selectedId && selectedId !== '__WIP__' && repo.commits[selectedId]) {
    const commit = repo.commits[selectedId];
    const files = getCommitDiff(repo, commit.id);
    const totalAdds = files.reduce((s, f) => s + f.additions, 0);
    const totalDels = files.reduce((s, f) => s + f.deletions, 0);

    return (
      <aside className="w-[360px] shrink-0 h-full flex flex-col bg-[var(--surface-sidebar)] border-l border-[var(--border-subtle)] text-[var(--text-primary)] overflow-hidden">
        {/* Commit Metadata Header */}
        <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
              <GitCommitHorizontal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span className="tabular-nums">{commit.shortId}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onBrowseCommit(commit.id)}
                title={`Browse full repository tree at commit ${commit.shortId}`}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-teal-600/14 text-teal-700 dark:text-teal-300 hover:bg-teal-600 hover:text-white transition-colors"
              >
                <FolderOpen className="w-3 h-3" />
                <span>Browse Tree</span>
              </button>
              <button
                type="button"
                onClick={onOpenWorkingTree}
                title="Open Working Directory & File Editor"
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-200/80 dark:bg-[#242C3E] text-slate-700 dark:text-slate-200 hover:bg-teal-600 hover:text-white transition-colors"
              >
                <span>WIP</span>
              </button>
              <button
                type="button"
                onClick={() => onCopySha(commit.id)}
                title="Copy full SHA"
                className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
              {commit.summary}
            </h2>
            {commit.body && (
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 whitespace-pre-wrap leading-relaxed">
                {commit.body}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1 text-xs">
            <span
              style={{ backgroundColor: `${commit.author.color}24`, color: commit.author.color }}
              className="w-6 h-6 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0"
            >
              {commit.author.initials}
            </span>
            <div className="min-w-0">
              <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {commit.author.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {new Date(commit.timestamp).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          </div>

          {/* Parent Commits */}
          {commit.parents.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{commit.parents.length > 1 ? 'Parents:' : 'Parent:'}</span>
              {commit.parents.map((pid) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onSelectCommit(pid)}
                  className="font-mono text-teal-700 dark:text-teal-400 hover:underline"
                >
                  {pid.slice(0, 7)}
                </button>
              ))}
            </div>
          )}

          {/* Quick Commit Actions */}
          <div className="grid grid-cols-4 gap-1.5 pt-1">
            <MiniActionButton
              icon={<GitBranchPlus className="w-3.5 h-3.5" />}
              label="Branch"
              onClick={() => onCreateBranchAt(commit.id)}
            />
            <MiniActionButton
              icon={<Tag className="w-3.5 h-3.5" />}
              label="Tag"
              onClick={() => onCreateTagAt(commit.id)}
            />
            <MiniActionButton
              icon={<GitMerge className="w-3.5 h-3.5" />}
              label="Pick"
              title="Cherry-pick commit onto HEAD"
              onClick={() => onCherryPick(commit.id)}
            />
            <MiniActionButton
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              label="Revert"
              onClick={() => onRevertCommit(commit.id)}
            />
          </div>
        </div>

        {/* Changed Files / Full Commit Tree */}
        <div className="flex-1 overflow-y-auto p-3">
          <div className="flex items-center justify-between gap-2 text-xs mb-2 px-1">
            <span className="font-semibold text-slate-600 dark:text-slate-400">
              {commitViewAllFiles
                ? `All Files (${Object.keys(commit.files).length})`
                : `Changed Files (${files.length})`}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">+{totalAdds}</span>{' '}
              <span className="text-rose-600 dark:text-rose-400">-{totalDels}</span>
            </span>
          </div>

          {/* Path | Tree + View all files bar */}
          <div className="flex items-center justify-between gap-2 px-1 mb-2.5 pb-2 border-b border-[var(--border-subtle)]">
            <div className="inline-flex rounded-md border border-[var(--border-subtle)] overflow-hidden text-[11px]">
              <button
                type="button"
                onClick={() => setCommitFileView('path')}
                className={`px-2 py-0.5 font-medium transition-colors ${
                  commitFileView === 'path'
                    ? 'bg-teal-600 text-white'
                    : 'bg-[var(--surface-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Path
              </button>
              <button
                type="button"
                onClick={() => setCommitFileView('tree')}
                className={`px-2 py-0.5 font-medium transition-colors ${
                  commitFileView === 'tree'
                    ? 'bg-teal-600 text-white'
                    : 'bg-[var(--surface-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Tree
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={commitViewAllFiles}
                onChange={(e) => setCommitViewAllFiles(e.target.checked)}
                className="rounded border-slate-400 text-teal-600 focus:ring-teal-500"
              />
              <span>View all files</span>
            </label>
          </div>

          {(() => {
            const changeByPath = new Map(files.map((f) => [f.path, f]));
            const displayedPaths = commitViewAllFiles
              ? Array.from(new Set([...Object.keys(commit.files), ...files.map((f) => f.path)])).sort()
              : files.map((f) => f.path);

            const renderCommitFileRow = (filePath: string, displayLabel: string, indentPx = 0) => {
              const ch = changeByPath.get(filePath);
              const content = commit.files[filePath] ?? '';
              return (
                <div
                  key={filePath}
                  style={indentPx > 0 ? { paddingLeft: indentPx } : undefined}
                  onClick={() =>
                    onOpenDiff(
                      ch
                        ? {
                            source: 'commit',
                            path: ch.path,
                            oldContent: ch.oldContent,
                            newContent: ch.newContent,
                            status: ch.status,
                            commitId: commit.id,
                          }
                        : {
                            source: 'commit',
                            path: filePath,
                            oldContent: content,
                            newContent: content,
                            status: 'modified',
                            commitId: commit.id,
                          }
                    )
                  }
                  className={`group w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs text-left cursor-pointer transition-colors ${
                    activeDiffPath === filePath
                      ? 'bg-teal-600/15 text-slate-900 dark:text-slate-100'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#202636]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {ch ? (
                      <StatusGlyph status={ch.status} />
                    ) : (
                      <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="font-mono text-[12px] truncate">{displayLabel}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {ch && (
                      <span className="font-mono text-[11px] tabular-nums group-hover:hidden">
                        <span className="text-emerald-600 dark:text-emerald-400">+{ch.additions}</span>{' '}
                        <span className="text-rose-600 dark:text-rose-400">-{ch.deletions}</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFileHistory(filePath);
                      }}
                      title={`View summarized history of ${filePath}`}
                      className="hidden group-hover:flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-white dark:bg-[#242C3E] border border-[#CBD5E1] dark:border-[#364056] text-slate-700 dark:text-slate-200 hover:border-teal-500"
                    >
                      <History className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                      <span>History</span>
                    </button>
                  </div>
                </div>
              );
            };

            if (commitFileView === 'path') {
              return (
                <div className="space-y-0.5">
                  {displayedPaths.map((p) => renderCommitFileRow(p, p))}
                </div>
              );
            }

            // Tree view grouped by folder path
            const groups = new Map<string, string[]>();
            for (const p of displayedPaths) {
              const slashIdx = p.lastIndexOf('/');
              const dir = slashIdx === -1 ? '(root)' : p.slice(0, slashIdx);
              const list = groups.get(dir) ?? [];
              list.push(p);
              groups.set(dir, list);
            }
            const sortedDirs = Array.from(groups.keys()).sort((a, b) =>
              a === '(root)' ? -1 : b === '(root)' ? 1 : a.localeCompare(b)
            );

            return (
              <div className="space-y-2">
                {sortedDirs.map((dir) => (
                  <div key={dir} className="space-y-0.5">
                    <div className="flex items-center gap-1.5 px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-muted)]">
                      <Folder className="w-3 h-3 text-teal-600/80 dark:text-teal-400/80 shrink-0" />
                      <span className="truncate">{dir}</span>
                    </div>
                    {(groups.get(dir) ?? []).map((fp) => {
                      const baseName = fp.includes('/') ? fp.slice(fp.lastIndexOf('/') + 1) : fp;
                      return renderCommitFileRow(fp, baseName, 16);
                    })}
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </aside>
    );
  }

  // --- MODE 4: WIP / WORKING DIRECTORY & COMMIT COMPOSER ---
  const { unstaged, staged } = getWorkingChanges(repo);
  const proactiveConflict =
    proactiveConflictDetection && !repo.mergeState?.inProgress
      ? getProactiveConflictFiles(repo)
      : null;
  const conflictList = repo.mergeState?.inProgress
    ? Object.values(repo.mergeState.conflicts)
    : [];
  const unresolvedCount = conflictList.filter((c) => !c.resolved).length;
  const allWorkingPaths = Object.keys(repo.workingTree).sort();

  const handleSubmitCommit = (e: React.FormEvent) => {
    e.preventDefault();
    const autoStage = staged.length === 0 && unstaged.length > 0 && !repo.mergeState?.inProgress;
    const ok = onCommit(summary, body, amend, autoStage);
    if (ok) {
      setSummary('');
      setBody('');
      setAmend(false);
    }
  };

  const handleCreateNewFile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFilePath.trim()) return;
    const initialContent = `// ${newFilePath.trim()}\nexport {};\n`;
    onCreateFile(newFilePath.trim(), initialContent);
    onOpenDiff({
      source: 'working-file',
      path: newFilePath.trim(),
      oldContent: '',
      newContent: initialContent,
      status: 'added',
      editable: true,
    });
    setNewFilePath('');
    setCreatingFile(false);
  };

  const canCommit =
    Boolean(summary.trim()) &&
    unresolvedCount === 0 &&
    (staged.length > 0 || unstaged.length > 0 || amend || Boolean(repo.mergeState?.inProgress));

  return (
    <aside className="w-[360px] shrink-0 h-full flex flex-col bg-[var(--surface-sidebar)] border-l border-[var(--border-subtle)] text-[var(--text-primary)] overflow-hidden">
      {/* Header */}
      <div className="shrink-0 h-10 px-3 flex items-center justify-between border-b border-[var(--border-subtle)]">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {showAllFiles ? 'Repository Files' : 'Working Directory'}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCreatingFile((v) => !v)}
            title="Create new file in working tree"
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#232A3C]"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>New File</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAllFiles((v) => !v)}
            title={showAllFiles ? 'Show changed files' : 'Browse & edit any file in repo'}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
              showAllFiles
                ? 'bg-teal-600/15 text-teal-700 dark:text-teal-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#232A3C]'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{showAllFiles ? 'Changes' : 'All Files'}</span>
          </button>
        </div>
      </div>

      {/* Inline New File Input */}
      {creatingFile && (
        <form
          onSubmit={handleCreateNewFile}
          className="shrink-0 p-2.5 border-b border-[#E2E8F0] dark:border-[#262D3D] bg-white dark:bg-[#1B202E] flex items-center gap-1.5"
        >
          <input
            type="text"
            autoFocus
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
            placeholder="src/utils/helper.ts"
            className="flex-1 h-7 px-2 text-xs font-mono rounded bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
          />
          <button
            type="submit"
            className="px-2.5 h-7 rounded text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white"
          >
            Create
          </button>
        </form>
      )}

      {/* Scrollable File Lists */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-[#232A3A]">
        {showAllFiles ? (
          <div className="p-2.5 space-y-0.5">
            <p className="px-2 pb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              Click any file to inspect or edit live in the working tree.
            </p>
            {allWorkingPaths.map((filePath) => {
              const base = repo.stagingIndex[filePath] ?? '';
              const cur = repo.workingTree[filePath] ?? '';
              const modified = base !== cur;
              return (
                <div
                  key={filePath}
                  onClick={() =>
                    onOpenDiff({
                      source: 'working-file',
                      path: filePath,
                      oldContent: base,
                      newContent: cur,
                      status: !Object.prototype.hasOwnProperty.call(repo.stagingIndex, filePath)
                        ? 'added'
                        : 'modified',
                      editable: true,
                    })
                  }
                  className="group flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs cursor-pointer text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#202636]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono text-[12px] truncate">{filePath}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {modified && (
                      <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                        M
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFileHistory(filePath);
                      }}
                      title={`View summarized history of ${filePath}`}
                      className="hidden group-hover:block p-0.5 rounded hover:bg-teal-500/20 text-slate-400 hover:text-teal-500"
                    >
                      <History className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFile(filePath);
                      }}
                      title={`Delete ${filePath}`}
                      className="hidden group-hover:block p-0.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {/* Proactive Conflict Prevention Notice */}
            {proactiveConflict && (
              <div className="p-3 bg-amber-500/8 border-b border-amber-500/25">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Potential conflict with {proactiveConflict.targetBranch}</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                  {proactiveConflict.files.length} file
                  {proactiveConflict.files.length === 1 ? '' : 's'} also changed on{' '}
                  <span className="font-mono">{proactiveConflict.targetBranch}</span>:{' '}
                  <span className="font-mono text-[var(--text-primary)]">
                    {proactiveConflict.files.slice(0, 3).join(', ')}
                    {proactiveConflict.files.length > 3 ? '…' : ''}
                  </span>
                </p>
              </div>
            )}

            {/* Merge Conflicts Section */}
            {conflictList.length > 0 && (
              <div className="p-3 bg-amber-500/6">
                <div className="flex items-center justify-between mb-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Conflicted Files</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-amber-700 dark:text-amber-300">
                    {unresolvedCount} remaining
                  </span>
                </div>
                <div className="space-y-1">
                  {conflictList.map((cf) => (
                    <button
                      key={cf.path}
                      type="button"
                      onClick={() => onOpenConflictFile(cf.path)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs bg-white dark:bg-[#1C2230] border border-amber-500/35 hover:border-amber-500 transition-colors"
                    >
                      <span className="font-mono text-[12px] text-slate-900 dark:text-slate-100 truncate">
                        {cf.path}
                      </span>
                      {cf.resolved ? (
                        <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Resolved
                        </span>
                      ) : (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 shrink-0">
                          Resolve
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Unstaged Files */}
            <div className="p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Unstaged Files{' '}
                  <span className="font-mono font-normal tabular-nums text-slate-400 dark:text-slate-500">
                    ({unstaged.length})
                  </span>
                </span>
                {unstaged.length > 0 && (
                  <button
                    type="button"
                    onClick={onStageAll}
                    className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-600/14 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/24 transition-colors"
                  >
                    Stage all
                  </button>
                )}
              </div>

              {unstaged.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500 py-2 px-1">
                  No unstaged edits. Open <button type="button" onClick={() => setShowAllFiles(true)} className="text-teal-600 dark:text-teal-400 hover:underline">All Files</button> to edit code live.
                </p>
              ) : (
                <div className="space-y-0.5">
                  {unstaged.map((ch) => (
                    <FileChangeRow
                      key={`u-${ch.path}`}
                      change={ch}
                      selected={activeDiffPath === ch.path}
                      onSelect={() =>
                        onOpenDiff({
                          source: 'unstaged',
                          path: ch.path,
                          oldContent: ch.oldContent,
                          newContent: ch.newContent,
                          status: ch.status,
                          editable: true,
                        })
                      }
                      actions={
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFileHistory(ch.path);
                            }}
                            title={`View history of ${ch.path}`}
                            className="p-1 rounded hover:bg-teal-500/20 text-slate-400 hover:text-teal-500"
                          >
                            <History className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDiscardFile(ch.path);
                            }}
                            title="Discard unstaged changes"
                            className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-500"
                          >
                            <Undo2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStageFile(ch.path);
                            }}
                            title="Stage file"
                            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Stage</span>
                          </button>
                        </>
                      }
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Staged Files */}
            <div className="p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Staged Files{' '}
                  <span className="font-mono font-normal tabular-nums text-slate-400 dark:text-slate-500">
                    ({staged.length})
                  </span>
                </span>
                {staged.length > 0 && (
                  <button
                    type="button"
                    onClick={onUnstageAll}
                    className="px-2 py-0.5 rounded text-[11px] font-medium bg-rose-500/12 text-rose-700 dark:text-rose-300 hover:bg-rose-500/22 transition-colors"
                  >
                    Unstage all
                  </button>
                )}
              </div>

              {staged.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500 py-2 px-1">
                  Stage files or individual hunks to prepare your commit.
                </p>
              ) : (
                <div className="space-y-0.5">
                  {staged.map((ch) => (
                    <FileChangeRow
                      key={`s-${ch.path}`}
                      change={ch}
                      selected={activeDiffPath === ch.path}
                      onSelect={() =>
                        onOpenDiff({
                          source: 'staged',
                          path: ch.path,
                          oldContent: ch.oldContent,
                          newContent: ch.newContent,
                          status: ch.status,
                          editable: false,
                        })
                      }
                      actions={
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFileHistory(ch.path);
                            }}
                            title={`View history of ${ch.path}`}
                            className="p-1 rounded hover:bg-teal-500/20 text-slate-400 hover:text-teal-500"
                          >
                            <History className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUnstageFile(ch.path);
                            }}
                            title="Unstage file"
                            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-200 dark:bg-[#2C3549] hover:bg-rose-600 hover:text-white text-slate-700 dark:text-slate-200 transition-colors"
                          >
                            <Minus className="w-3 h-3" />
                            <span>Unstage</span>
                          </button>
                        </>
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Commit Message Composer (Pinned Bottom of Right Panel) */}
      <form
        onSubmit={handleSubmitCommit}
        className="shrink-0 p-3 bg-[var(--surface-panel)] border-t border-[var(--border-subtle)] space-y-2"
      >
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Commit Message</span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={generatingCommit || (staged.length === 0 && unstaged.length === 0)}
              onClick={async () => {
                const targetChanges = staged.length > 0 ? staged : unstaged;
                if (targetChanges.length === 0) return;
                setGeneratingCommit(true);
                try {
                  const diffItems = targetChanges.map((c) => {
                    const fd = computeFileDiff(c.path, c.oldContent, c.newContent, c.status, 2);
                    const preview = fd.hunks
                      .map((h) =>
                        [
                          h.header,
                          ...h.lines.map(
                            (l) =>
                              `${l.type === 'add' ? '+' : l.type === 'delete' ? '-' : ' '}${l.content}`
                          ),
                        ].join('\n')
                      )
                      .join('\n');
                    return { path: c.path, status: c.status, diffPreview: preview };
                  });
                  const res = await requestAiCommitMessage({
                    backend: aiBackend,
                    style: commitStyle,
                    branchName: activeBranch,
                    changes: diffItems,
                  });
                  setSummary(res.summary);
                  setBody(res.body);
                  onNotify('Drafted commit message from current diff.');
                } catch (err) {
                  onNotify(
                    err instanceof Error ? err.message : 'Unable to generate commit message.',
                    false
                  );
                } finally {
                  setGeneratingCommit(false);
                }
              }}
              title="Draft commit summary & description with AI"
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-teal-600/12 text-teal-700 dark:text-teal-300 hover:bg-teal-600/22 disabled:opacity-40 transition-colors"
            >
              {generatingCommit ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Bot className="w-3 h-3" />
              )}
              <span>{generatingCommit ? 'Drafting...' : 'AI Fill'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenAiSettings}
              title="Configure AI backend and commit style"
              className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline"
            >
              Style
            </button>
            <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={amend}
                onChange={(e) => handleToggleAmend(e.target.checked)}
                disabled={Boolean(repo.mergeState?.inProgress)}
                className="rounded border-slate-400 text-teal-600 focus:ring-teal-500"
              />
              <span>Amend</span>
            </label>
          </div>
        </div>

        <div className="relative">
          <input
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Summary (required)"
            className="w-full h-8 pl-2.5 pr-9 text-xs rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#2E364A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-500"
          />
          <span
            className={`absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] tabular-nums ${
              summary.length > 72 ? 'text-amber-500' : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {72 - summary.length}
          </span>
        </div>

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          placeholder="Description (optional)"
          className="w-full p-2.5 text-xs rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#2E364A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-500 resize-none"
        />

        <button
          type="submit"
          disabled={!canCommit}
          className={`w-full h-9 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            canCommit
              ? 'bg-teal-600 hover:bg-teal-700 text-white'
              : 'bg-slate-200 dark:bg-[#232939] text-slate-400 dark:text-slate-500 cursor-not-allowed'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          <span>
            {repo.mergeState?.inProgress
              ? unresolvedCount > 0
                ? `Resolve ${unresolvedCount} conflict(s) first`
                : 'Complete Merge Commit'
              : amend
                ? `Amend commit on ${activeBranch}`
                : staged.length > 0
                  ? `Commit ${staged.length} staged file${staged.length > 1 ? 's' : ''}`
                  : unstaged.length > 0
                    ? `Stage all & commit to ${activeBranch}`
                    : `Commit changes to ${activeBranch}`}
          </span>
        </button>
      </form>
    </aside>
  );
});

interface FileChangeRowProps {
  change: FileChange;
  selected: boolean;
  onSelect: () => void;
  actions: React.ReactNode;
}

const FileChangeRow: React.FC<FileChangeRowProps> = ({
  change,
  selected,
  onSelect,
  actions,
}) => (
  <div
    onClick={onSelect}
    className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
      selected
        ? 'bg-teal-600/14 text-slate-900 dark:text-slate-100'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#202636]'
    }`}
  >
    <div className="flex items-center gap-2 min-w-0">
      <StatusGlyph status={change.status} />
      <span className="font-mono text-[12px] truncate" title={change.path}>
        {change.path}
      </span>
    </div>
    <div className="flex items-center gap-1 shrink-0">
      <span className="font-mono text-[11px] tabular-nums group-hover:hidden">
        {change.additions > 0 && (
          <span className="text-emerald-600 dark:text-emerald-400">+{change.additions}</span>
        )}
        {change.additions > 0 && change.deletions > 0 && ' '}
        {change.deletions > 0 && (
          <span className="text-rose-600 dark:text-rose-400">-{change.deletions}</span>
        )}
      </span>
      <div className="hidden group-hover:flex items-center gap-1">{actions}</div>
    </div>
  </div>
);

const MiniActionButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  title?: string;
}> = ({ icon, label, onClick, title }) => (
  <button
    type="button"
    onClick={onClick}
    title={title ?? label}
    className="flex flex-col items-center justify-center gap-1 py-1.5 rounded-md border border-[#CBD5E1] dark:border-[#2C3549] bg-white dark:bg-[#1B202E] text-slate-700 dark:text-slate-300 hover:border-teal-500/60 hover:text-teal-700 dark:hover:text-teal-300 transition-colors"
  >
    {icon}
    <span className="text-[10px] font-medium">{label}</span>
  </button>
);

// Export unused helper check clean
export { computeRawDiff };
