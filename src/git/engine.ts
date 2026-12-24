import {
  applySingleHunk,
  computeFileDiff,
  diffTrees,
  renderResolvedBlocks,
  threeWayMergeText,
} from './diff';
import { getCommitAncestors, getHeadCommitId, LANE_COLORS } from './graphLayout';
import {
  FileChange,
  FileDiff,
  FileStatus,
  GitAuthor,
  GitCommit,
  GitStash,
  MergeConflictFile,
  RepoSnapshot,
  RepoState,
} from './types';

export interface GitActionResult {
  repo: RepoState;
  ok: boolean;
  message: string;
}

export function generateSha(seed: string): string {
  // Deterministic-looking 40-char hex hash
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const parts: string[] = [];
  for (let round = 0; round < 5; round++) {
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const val = ((h1 >>> 0).toString(16).padStart(8, '0'));
    parts.push(val);
  }
  return parts.join('').slice(0, 40);
}

function cloneRecordEntries<T extends object>(rec: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(rec)) {
    out[key] = { ...rec[key] };
  }
  return out;
}

/**
 * Captures a lightweight structural-sharing snapshot of repo state.
 * Immutable GitCommit objects and JS file-content strings are shared by reference
 * instead of deep-cloned via structuredClone, dramatically reducing RAM and GC churn.
 */
export function extractSnapshot(repo: RepoState): RepoSnapshot {
  return {
    commits: { ...repo.commits },
    branches: cloneRecordEntries(repo.branches),
    remoteBranches: cloneRecordEntries(repo.remoteBranches),
    tags: cloneRecordEntries(repo.tags),
    stashes: repo.stashes.map((s) => ({ ...s })),
    pullRequests: repo.pullRequests.map((pr) => ({ ...pr })),
    head: { ...repo.head },
    workingTree: { ...repo.workingTree },
    stagingIndex: { ...repo.stagingIndex },
    mergeState: repo.mergeState ? structuredClone(repo.mergeState) : null,
  };
}

function hydrateSnapshot(snap: RepoSnapshot): RepoSnapshot {
  return {
    commits: { ...snap.commits },
    branches: cloneRecordEntries(snap.branches),
    remoteBranches: cloneRecordEntries(snap.remoteBranches),
    tags: cloneRecordEntries(snap.tags),
    stashes: snap.stashes.map((s) => ({ ...s })),
    pullRequests: snap.pullRequests.map((pr) => ({ ...pr })),
    head: { ...snap.head },
    workingTree: { ...snap.workingTree },
    stagingIndex: { ...snap.stagingIndex },
    mergeState: snap.mergeState ? structuredClone(snap.mergeState) : null,
  };
}

function withUndo(repo: RepoState, label: string, mutate: (next: RepoState) => void): RepoState {
  const prevSnap = extractSnapshot(repo);
  const next: RepoState = {
    ...repo,
    ...hydrateSnapshot(prevSnap),
    pendingRemoteCommits: repo.pendingRemoteCommits,
    pendingRemoteRefs: { ...repo.pendingRemoteRefs },
    undoStack: [...repo.undoStack.slice(-29), { label, snapshot: prevSnap }],
    redoStack: [],
  };
  mutate(next);
  return next;
}

export function undoAction(repo: RepoState): GitActionResult {
  if (repo.undoStack.length === 0) {
    return { repo, ok: false, message: 'Nothing to undo.' };
  }
  const last = repo.undoStack[repo.undoStack.length - 1];
  const currentSnap = extractSnapshot(repo);
  const next: RepoState = {
    ...repo,
    ...hydrateSnapshot(last.snapshot),
    undoStack: repo.undoStack.slice(0, -1),
    redoStack: [...repo.redoStack, { label: last.label, snapshot: currentSnap }],
  };
  return { repo: next, ok: true, message: `Undid: ${last.label}` };
}

export function redoAction(repo: RepoState): GitActionResult {
  if (repo.redoStack.length === 0) {
    return { repo, ok: false, message: 'Nothing to redo.' };
  }
  const last = repo.redoStack[repo.redoStack.length - 1];
  const currentSnap = extractSnapshot(repo);
  const next: RepoState = {
    ...repo,
    ...hydrateSnapshot(last.snapshot),
    redoStack: repo.redoStack.slice(0, -1),
    undoStack: [...repo.undoStack, { label: last.label, snapshot: currentSnap }],
  };
  return { repo: next, ok: true, message: `Redid: ${last.label}` };
}

export function getHeadFiles(repo: RepoState): Record<string, string> {
  const headId = getHeadCommitId(repo);
  return headId && repo.commits[headId] ? repo.commits[headId].files : {};
}

export function getWorkingChanges(repo: RepoState): {
  unstaged: FileChange[];
  staged: FileChange[];
  hasAnyChanges: boolean;
} {
  const headFiles = getHeadFiles(repo);
  const staged = diffTrees(headFiles, repo.stagingIndex);
  const unstaged = diffTrees(repo.stagingIndex, repo.workingTree);
  return {
    unstaged,
    staged,
    hasAnyChanges: unstaged.length > 0 || staged.length > 0 || Boolean(repo.mergeState?.inProgress),
  };
}

export function getCommitDiff(repo: RepoState, commitId: string): FileChange[] {
  const commit = repo.commits[commitId];
  if (!commit) return [];
  const parentId = commit.parents[0];
  const parentFiles = parentId && repo.commits[parentId] ? repo.commits[parentId].files : {};
  return diffTrees(parentFiles, commit.files);
}

export interface FileHistoryEntry {
  commit: GitCommit;
  status: FileStatus;
  additions: number;
  deletions: number;
  hunkCount: number;
  oldContent: string;
  newContent: string;
  changedSymbols: string[];
  localBranches: string[];
  tags: string[];
}

export interface FileContributorStat {
  author: GitAuthor;
  commits: number;
  additions: number;
  deletions: number;
}

export interface FileHistoryReport {
  path: string;
  entries: FileHistoryEntry[];
  totalCommits: number;
  totalAdditions: number;
  totalDeletions: number;
  currentLineCount: number;
  existsInHead: boolean;
  workingStatus: 'clean' | 'unstaged' | 'staged' | 'both';
  contributors: FileContributorStat[];
  createdAt: number | null;
  lastModifiedAt: number | null;
}

const SYMBOL_PATTERNS = [
  /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/,
  /(?:export\s+)?(?:interface|type|class|enum)\s+([A-Za-z0-9_$]+)/,
  /(?:export\s+)?(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=/,
  /^#{1,3}\s+(.{2,36})$/,
  /(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)/,
  /(?:pub\s+)?struct\s+([A-Za-z0-9_]+)/,
];

function extractChangedSymbols(diff: FileDiff): string[] {
  const found = new Set<string>();
  for (const h of diff.hunks) {
    for (const line of h.lines) {
      if (line.type === 'context') continue;
      const trimmed = line.content.trim();
      for (const re of SYMBOL_PATTERNS) {
        const m = trimmed.match(re);
        if (m && m[1]) {
          found.add(m[1].trim());
          break;
        }
      }
      if (found.size >= 5) return Array.from(found);
    }
  }
  return Array.from(found);
}

/**
 * Returns every unique file path across the working tree and all commits in the repo.
 */
export function getAllRepoFilePaths(repo: RepoState): string[] {
  const paths = new Set<string>(Object.keys(repo.workingTree));
  for (const commit of Object.values(repo.commits)) {
    for (const p of Object.keys(commit.files)) {
      paths.add(p);
    }
  }
  return Array.from(paths).sort();
}

/**
 * Computes a well-summarized single-file Git history across all commits reachable from HEAD
 * (plus any branch tips if the file only lives on another branch).
 */
export function getFileHistory(repo: RepoState, filePath: string): FileHistoryReport {
  const headId = getHeadCommitId(repo);
  const reachable = headId ? getCommitAncestors(repo, [headId]) : new Set<string>();

  // If the file isn't in HEAD's ancestry, inspect all commits in the repo so branch-only files work too
  const candidateCommits = (
    reachable.size > 0
      ? Array.from(reachable)
          .map((id) => repo.commits[id])
          .filter(Boolean)
      : Object.values(repo.commits)
  ).sort((a, b) => b.timestamp - a.timestamp);

  // Build ref lookup maps
  const branchesByCommit = new Map<string, string[]>();
  for (const br of Object.values(repo.branches)) {
    const arr = branchesByCommit.get(br.commitId) ?? [];
    arr.push(br.name);
    branchesByCommit.set(br.commitId, arr);
  }
  const tagsByCommit = new Map<string, string[]>();
  for (const tg of Object.values(repo.tags)) {
    const arr = tagsByCommit.get(tg.commitId) ?? [];
    arr.push(tg.name);
    tagsByCommit.set(tg.commitId, arr);
  }

  const collectFrom = (commits: GitCommit[]): FileHistoryEntry[] => {
    const result: FileHistoryEntry[] = [];
    for (const commit of commits) {
      const parentId = commit.parents[0];
      const parentFiles = parentId && repo.commits[parentId] ? repo.commits[parentId].files : {};
      const hadBefore = Object.prototype.hasOwnProperty.call(parentFiles, filePath);
      const hasNow = Object.prototype.hasOwnProperty.call(commit.files, filePath);

      if (!hadBefore && !hasNow) continue;
      const oldContent = parentFiles[filePath] ?? '';
      const newContent = commit.files[filePath] ?? '';
      if (hadBefore && hasNow && oldContent === newContent) continue;

      const status: FileStatus = !hadBefore ? 'added' : !hasNow ? 'deleted' : 'modified';
      const diff = computeFileDiff(filePath, oldContent, newContent, status, 2);

      result.push({
        commit,
        status,
        additions: diff.additions,
        deletions: diff.deletions,
        hunkCount: diff.hunks.length,
        oldContent,
        newContent,
        changedSymbols: extractChangedSymbols(diff),
        localBranches: branchesByCommit.get(commit.id) ?? [],
        tags: tagsByCommit.get(commit.id) ?? [],
      });
    }
    return result;
  };

  let entries = collectFrom(candidateCommits);
  if (entries.length === 0) {
    const allSorted = Object.values(repo.commits).sort((a, b) => b.timestamp - a.timestamp);
    entries = collectFrom(allSorted);
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  const contribMap = new Map<string, FileContributorStat>();

  for (const e of entries) {
    totalAdditions += e.additions;
    totalDeletions += e.deletions;
    const key = e.commit.author.email || e.commit.author.name;
    const cur = contribMap.get(key) ?? {
      author: e.commit.author,
      commits: 0,
      additions: 0,
      deletions: 0,
    };
    cur.commits += 1;
    cur.additions += e.additions;
    cur.deletions += e.deletions;
    contribMap.set(key, cur);
  }

  const headFiles = getHeadFiles(repo);
  const existsInHead = Object.prototype.hasOwnProperty.call(headFiles, filePath);
  const currentContent = repo.workingTree[filePath] ?? headFiles[filePath] ?? '';
  const currentLineCount = currentContent ? currentContent.split('\n').length : 0;

  const { unstaged, staged } = getWorkingChanges(repo);
  const isUnstaged = unstaged.some((f) => f.path === filePath);
  const isStaged = staged.some((f) => f.path === filePath);
  const workingStatus: FileHistoryReport['workingStatus'] =
    isUnstaged && isStaged ? 'both' : isStaged ? 'staged' : isUnstaged ? 'unstaged' : 'clean';

  return {
    path: filePath,
    entries,
    totalCommits: entries.length,
    totalAdditions,
    totalDeletions,
    currentLineCount,
    existsInHead,
    workingStatus,
    contributors: Array.from(contribMap.values()).sort((a, b) => b.commits - a.commits),
    createdAt: entries.length > 0 ? entries[entries.length - 1].commit.timestamp : null,
    lastModifiedAt: entries.length > 0 ? entries[0].commit.timestamp : null,
  };
}

/**
 * Finds the lowest common ancestor (merge-base) of two commits via BFS distance sum.
 */
export function findMergeBase(repo: RepoState, commitA: string, commitB: string): string | null {
  if (commitA === commitB) return commitA;
  const distA = new Map<string, number>();
  const qA: [string, number][] = [[commitA, 0]];
  while (qA.length > 0) {
    const [id, d] = qA.shift()!;
    if (distA.has(id) || !repo.commits[id]) continue;
    distA.set(id, d);
    for (const p of repo.commits[id].parents) {
      qA.push([p, d + 1]);
    }
  }

  let bestId: string | null = null;
  let bestScore = Infinity;
  const visitedB = new Set<string>();
  const qB: [string, number][] = [[commitB, 0]];
  while (qB.length > 0) {
    const [id, d] = qB.shift()!;
    if (visitedB.has(id) || !repo.commits[id]) continue;
    visitedB.add(id);
    if (distA.has(id)) {
      const score = distA.get(id)! + d;
      if (score < bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    for (const p of repo.commits[id].parents) {
      qB.push([p, d + 1]);
    }
  }
  return bestId;
}

export function getAheadBehind(
  repo: RepoState,
  branchName: string
): { ahead: number; behind: number } {
  const local = repo.branches[branchName];
  if (!local || !local.upstream) return { ahead: 0, behind: 0 };
  const remote = repo.remoteBranches[local.upstream];
  if (!remote) return { ahead: 0, behind: 0 };
  if (local.commitId === remote.commitId) return { ahead: 0, behind: 0 };

  const localAnc = getCommitAncestors(repo, [local.commitId]);
  const remoteAnc = getCommitAncestors(repo, [remote.commitId]);

  let ahead = 0;
  for (const id of localAnc) {
    if (!remoteAnc.has(id)) ahead++;
  }
  let behind = 0;
  for (const id of remoteAnc) {
    if (!localAnc.has(id)) behind++;
  }
  return { ahead, behind };
}

export function isAncestor(repo: RepoState, possibleAncestor: string, commitId: string): boolean {
  return getCommitAncestors(repo, [commitId]).has(possibleAncestor);
}

// --- Staging & Working Tree Operations ---

export function stageFile(repo: RepoState, path: string): GitActionResult {
  const next = withUndo(repo, `Stage ${path}`, (draft) => {
    if (Object.prototype.hasOwnProperty.call(draft.workingTree, path)) {
      draft.stagingIndex[path] = draft.workingTree[path];
    } else {
      delete draft.stagingIndex[path];
    }
  });
  return { repo: next, ok: true, message: `Staged ${path}` };
}

export function unstageFile(repo: RepoState, path: string): GitActionResult {
  const headFiles = getHeadFiles(repo);
  const next = withUndo(repo, `Unstage ${path}`, (draft) => {
    if (Object.prototype.hasOwnProperty.call(headFiles, path)) {
      draft.stagingIndex[path] = headFiles[path];
    } else {
      delete draft.stagingIndex[path];
    }
  });
  return { repo: next, ok: true, message: `Unstaged ${path}` };
}

export function stageAll(repo: RepoState): GitActionResult {
  const next = withUndo(repo, 'Stage all changes', (draft) => {
    draft.stagingIndex = { ...draft.workingTree };
  });
  return { repo: next, ok: true, message: 'Staged all modified files.' };
}

export function unstageAll(repo: RepoState): GitActionResult {
  const headFiles = getHeadFiles(repo);
  const next = withUndo(repo, 'Unstage all changes', (draft) => {
    draft.stagingIndex = { ...headFiles };
  });
  return { repo: next, ok: true, message: 'Unstaged all files.' };
}

export function stageHunk(repo: RepoState, path: string, hunkIndex: number): GitActionResult {
  const indexContent = repo.stagingIndex[path] ?? '';
  const workContent = repo.workingTree[path] ?? '';
  const updated = applySingleHunk(indexContent, workContent, hunkIndex, 'forward');
  const next = withUndo(repo, `Stage hunk in ${path}`, (draft) => {
    draft.stagingIndex[path] = updated;
  });
  return { repo: next, ok: true, message: `Staged hunk #${hunkIndex + 1} in ${path}` };
}

export function unstageHunk(repo: RepoState, path: string, hunkIndex: number): GitActionResult {
  const headContent = getHeadFiles(repo)[path] ?? '';
  const indexContent = repo.stagingIndex[path] ?? '';
  const updated = applySingleHunk(headContent, indexContent, hunkIndex, 'reverse');
  const next = withUndo(repo, `Unstage hunk in ${path}`, (draft) => {
    draft.stagingIndex[path] = updated;
  });
  return { repo: next, ok: true, message: `Unstaged hunk #${hunkIndex + 1} in ${path}` };
}

export function discardHunk(repo: RepoState, path: string, hunkIndex: number): GitActionResult {
  const indexContent = repo.stagingIndex[path] ?? '';
  const workContent = repo.workingTree[path] ?? '';
  const updated = applySingleHunk(indexContent, workContent, hunkIndex, 'reverse');
  const next = withUndo(repo, `Discard hunk in ${path}`, (draft) => {
    draft.workingTree[path] = updated;
  });
  return { repo: next, ok: true, message: `Discarded hunk #${hunkIndex + 1} in ${path}` };
}

export function discardFile(repo: RepoState, path: string): GitActionResult {
  const next = withUndo(repo, `Discard changes in ${path}`, (draft) => {
    if (Object.prototype.hasOwnProperty.call(draft.stagingIndex, path)) {
      draft.workingTree[path] = draft.stagingIndex[path];
    } else {
      delete draft.workingTree[path];
    }
  });
  return { repo: next, ok: true, message: `Discarded unstaged changes in ${path}` };
}

export function editWorkingFile(repo: RepoState, path: string, content: string): GitActionResult {
  const next = withUndo(repo, `Edit ${path}`, (draft) => {
    draft.workingTree[path] = content;
  });
  return { repo: next, ok: true, message: `Saved ${path}` };
}

export function createWorkingFile(repo: RepoState, path: string, content: string): GitActionResult {
  const cleanPath = path.trim().replace(/^\/+/, '');
  if (!cleanPath) {
    return { repo, ok: false, message: 'File path cannot be empty.' };
  }
  if (Object.prototype.hasOwnProperty.call(repo.workingTree, cleanPath)) {
    return { repo, ok: false, message: `File ${cleanPath} already exists.` };
  }
  const next = withUndo(repo, `Create ${cleanPath}`, (draft) => {
    draft.workingTree[cleanPath] = content;
  });
  return { repo: next, ok: true, message: `Created ${cleanPath}` };
}

export function deleteWorkingFile(repo: RepoState, path: string): GitActionResult {
  if (!Object.prototype.hasOwnProperty.call(repo.workingTree, path)) {
    return { repo, ok: false, message: `File ${path} not found.` };
  }
  const next = withUndo(repo, `Delete ${path}`, (draft) => {
    delete draft.workingTree[path];
  });
  return { repo: next, ok: true, message: `Deleted ${path} from working tree` };
}

// --- Commit ---

export function createCommit(
  repo: RepoState,
  summary: string,
  body: string,
  options?: { amend?: boolean; autoStage?: boolean }
): GitActionResult {
  const cleanSummary = summary.trim();
  if (!cleanSummary) {
    return { repo, ok: false, message: 'Commit summary is required.' };
  }

  const headId = getHeadCommitId(repo);
  const headCommit = headId ? repo.commits[headId] : null;
  const nextIndex = options?.autoStage ? { ...repo.workingTree } : { ...repo.stagingIndex };

  const stagedDiff = diffTrees(headCommit?.files ?? {}, nextIndex);
  if (!options?.amend && stagedDiff.length === 0 && !repo.mergeState?.inProgress) {
    return { repo, ok: false, message: 'No staged changes to commit.' };
  }

  if (repo.mergeState?.inProgress) {
    const unresolved = Object.values(repo.mergeState.conflicts).filter((c) => !c.resolved);
    if (unresolved.length > 0) {
      return {
        repo,
        ok: false,
        message: `Resolve ${unresolved.length} conflicted file(s) before committing merge.`,
      };
    }
  }

  const now = Date.now();
  let parents: string[] = [];
  if (options?.amend && headCommit) {
    parents = [...headCommit.parents];
  } else if (repo.mergeState?.inProgress && headId) {
    parents = [headId, repo.mergeState.sourceCommitId];
  } else if (headId) {
    parents = [headId];
  }

  const sha = generateSha(`${cleanSummary}|${now}|${parents.join(',')}|${Object.keys(nextIndex).length}`);
  const commit: GitCommit = {
    id: sha,
    shortId: sha.slice(0, 7),
    summary: cleanSummary,
    body: body.trim(),
    author: repo.currentUser,
    timestamp: now,
    parents,
    files: { ...nextIndex },
  };

  const next = withUndo(repo, options?.amend ? `Amend commit` : `Commit "${cleanSummary}"`, (draft) => {
    draft.commits[sha] = commit;
    draft.stagingIndex = { ...nextIndex };
    if (options?.autoStage) {
      draft.workingTree = { ...nextIndex };
    }
    if (draft.head.type === 'branch') {
      draft.branches[draft.head.ref].commitId = sha;
    } else {
      draft.head = { type: 'detached', commitId: sha };
    }
    draft.mergeState = null;
  });

  return {
    repo: next,
    ok: true,
    message: options?.amend
      ? `Amended commit ${commit.shortId}`
      : `Committed ${commit.shortId}: ${cleanSummary}`,
  };
}

// --- Branch & Checkout ---

export function checkoutBranch(repo: RepoState, branchName: string): GitActionResult {
  if (repo.mergeState?.inProgress) {
    return { repo, ok: false, message: 'Finish or abort the active merge before switching branches.' };
  }
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return {
      repo,
      ok: false,
      message: 'Uncommitted changes present. Stash, commit, or discard them before checking out.',
    };
  }

  // Handle checking out a remote branch -> create local tracking branch automatically
  if (!repo.branches[branchName] && repo.remoteBranches[branchName]) {
    const rbr = repo.remoteBranches[branchName];
    const localName = rbr.name;
    const commit = repo.commits[rbr.commitId];
    const next = withUndo(repo, `Checkout ${rbr.fullName}`, (draft) => {
      draft.branches[localName] = {
        name: localName,
        commitId: rbr.commitId,
        upstream: rbr.fullName,
        color: LANE_COLORS[Object.keys(draft.branches).length % LANE_COLORS.length],
      };
      draft.head = { type: 'branch', ref: localName };
      draft.workingTree = { ...commit.files };
      draft.stagingIndex = { ...commit.files };
    });
    return { repo: next, ok: true, message: `Checked out local branch ${localName} tracking ${rbr.fullName}` };
  }

  const branch = repo.branches[branchName];
  if (!branch) {
    return { repo, ok: false, message: `Branch "${branchName}" does not exist.` };
  }

  const commit = repo.commits[branch.commitId];
  const next = withUndo(repo, `Checkout ${branchName}`, (draft) => {
    draft.head = { type: 'branch', ref: branchName };
    draft.workingTree = { ...commit.files };
    draft.stagingIndex = { ...commit.files };
  });
  return { repo: next, ok: true, message: `Switched to branch '${branchName}'` };
}

export function checkoutCommit(repo: RepoState, commitId: string): GitActionResult {
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Commit or stash your changes before detaching HEAD.' };
  }
  const commit = repo.commits[commitId];
  if (!commit) return { repo, ok: false, message: 'Commit not found.' };

  const next = withUndo(repo, `Checkout ${commit.shortId}`, (draft) => {
    draft.head = { type: 'detached', commitId };
    draft.workingTree = { ...commit.files };
    draft.stagingIndex = { ...commit.files };
  });
  return { repo: next, ok: true, message: `HEAD is now detached at ${commit.shortId}` };
}

export function createBranch(
  repo: RepoState,
  name: string,
  fromCommitId?: string,
  checkoutAfter = true
): GitActionResult {
  const clean = name.trim().replace(/\s+/g, '-');
  if (!clean) return { repo, ok: false, message: 'Branch name cannot be empty.' };
  if (repo.branches[clean]) {
    return { repo, ok: false, message: `Branch '${clean}' already exists.` };
  }

  const targetId = fromCommitId ?? getHeadCommitId(repo);
  if (!targetId || !repo.commits[targetId]) {
    return { repo, ok: false, message: 'Base commit not found.' };
  }

  const { hasAnyChanges } = getWorkingChanges(repo);
  const headId = getHeadCommitId(repo);
  if (checkoutAfter && targetId !== headId && hasAnyChanges) {
    return {
      repo,
      ok: false,
      message: 'Uncommitted changes would be overwritten. Create without checking out or stash first.',
    };
  }

  const next = withUndo(repo, `Create branch ${clean}`, (draft) => {
    draft.branches[clean] = {
      name: clean,
      commitId: targetId,
      color: LANE_COLORS[(Object.keys(draft.branches).length + 1) % LANE_COLORS.length],
    };
    if (checkoutAfter) {
      draft.head = { type: 'branch', ref: clean };
      if (targetId !== headId) {
        const files = draft.commits[targetId].files;
        draft.workingTree = { ...files };
        draft.stagingIndex = { ...files };
      }
    }
  });
  return {
    repo: next,
    ok: true,
    message: checkoutAfter
      ? `Created and switched to branch '${clean}'`
      : `Created branch '${clean}'`,
  };
}

export function deleteBranch(repo: RepoState, name: string): GitActionResult {
  if (!repo.branches[name]) return { repo, ok: false, message: `Branch '${name}' not found.` };
  if (repo.head.type === 'branch' && repo.head.ref === name) {
    return { repo, ok: false, message: 'Cannot delete the currently checked-out branch.' };
  }
  const next = withUndo(repo, `Delete branch ${name}`, (draft) => {
    delete draft.branches[name];
  });
  return { repo: next, ok: true, message: `Deleted branch '${name}'` };
}

export function renameBranch(repo: RepoState, oldName: string, newName: string): GitActionResult {
  const clean = newName.trim().replace(/\s+/g, '-');
  if (!clean) return { repo, ok: false, message: 'New branch name cannot be empty.' };
  if (!repo.branches[oldName]) return { repo, ok: false, message: `Branch '${oldName}' not found.` };
  if (repo.branches[clean]) return { repo, ok: false, message: `Branch '${clean}' already exists.` };

  const next = withUndo(repo, `Rename ${oldName} to ${clean}`, (draft) => {
    const br = draft.branches[oldName];
    delete draft.branches[oldName];
    draft.branches[clean] = { ...br, name: clean };
    if (draft.head.type === 'branch' && draft.head.ref === oldName) {
      draft.head = { type: 'branch', ref: clean };
    }
  });
  return { repo: next, ok: true, message: `Renamed branch '${oldName}' to '${clean}'` };
}

export function editCommitMessage(
  repo: RepoState,
  commitId: string,
  newSummary: string
): GitActionResult {
  const clean = newSummary.trim();
  if (!clean) return { repo, ok: false, message: 'Commit message cannot be empty.' };
  const target = repo.commits[commitId];
  if (!target) return { repo, ok: false, message: 'Commit not found.' };

  const next = withUndo(repo, `Edit message on ${target.shortId}`, (draft) => {
    draft.commits[commitId] = {
      ...draft.commits[commitId],
      summary: clean,
    };
  });
  return {
    repo: next,
    ok: true,
    message: `Updated commit message on ${target.shortId}`,
  };
}

// --- Merge & 3-Way Conflict Resolution ---

export function mergeBranch(repo: RepoState, sourceBranchName: string): GitActionResult {
  if (repo.head.type !== 'branch') {
    return { repo, ok: false, message: 'Checkout a local branch before merging.' };
  }
  const targetBranchName = repo.head.ref;
  if (sourceBranchName === targetBranchName) {
    return { repo, ok: false, message: 'Cannot merge a branch into itself.' };
  }
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Commit or stash uncommitted changes before merging.' };
  }

  const sourceCommitId =
    repo.branches[sourceBranchName]?.commitId ?? repo.remoteBranches[sourceBranchName]?.commitId;
  if (!sourceCommitId || !repo.commits[sourceCommitId]) {
    return { repo, ok: false, message: `Branch '${sourceBranchName}' not found.` };
  }

  const targetCommitId = repo.branches[targetBranchName].commitId;
  if (sourceCommitId === targetCommitId || isAncestor(repo, sourceCommitId, targetCommitId)) {
    return { repo, ok: true, message: `Already up to date with '${sourceBranchName}'.` };
  }

  // Fast-forward merge if target is ancestor of source
  if (isAncestor(repo, targetCommitId, sourceCommitId)) {
    const srcFiles = repo.commits[sourceCommitId].files;
    const next = withUndo(repo, `Fast-forward ${targetBranchName} to ${sourceBranchName}`, (draft) => {
      draft.branches[targetBranchName].commitId = sourceCommitId;
      draft.workingTree = { ...srcFiles };
      draft.stagingIndex = { ...srcFiles };
    });
    return {
      repo: next,
      ok: true,
      message: `Fast-forwarded '${targetBranchName}' to '${sourceBranchName}' (${sourceCommitId.slice(0, 7)})`,
    };
  }

  // 3-Way Merge
  const baseId = findMergeBase(repo, targetCommitId, sourceCommitId);
  const baseFiles = baseId && repo.commits[baseId] ? repo.commits[baseId].files : {};
  const oursFiles = repo.commits[targetCommitId].files;
  const theirsFiles = repo.commits[sourceCommitId].files;

  const allPaths = new Set([
    ...Object.keys(baseFiles),
    ...Object.keys(oursFiles),
    ...Object.keys(theirsFiles),
  ]);

  const mergedFiles: Record<string, string> = {};
  const conflicts: Record<string, MergeConflictFile> = {};

  for (const path of Array.from(allPaths).sort()) {
    const b = baseFiles[path];
    const o = oursFiles[path];
    const t = theirsFiles[path];

    if (o === t) {
      if (o !== undefined) mergedFiles[path] = o;
    } else if (o === b) {
      if (t !== undefined) mergedFiles[path] = t;
    } else if (t === b) {
      if (o !== undefined) mergedFiles[path] = o;
    } else {
      // Both sides changed this file differently from base
      const res = threeWayMergeText(b ?? '', o ?? '', t ?? '');
      if (res.hasConflict) {
        conflicts[path] = {
          path,
          baseContent: b ?? '',
          oursContent: o ?? '',
          theirsContent: t ?? '',
          blocks: res.blocks,
          resolvedContent: res.mergedContent,
          resolved: false,
        };
        mergedFiles[path] = res.mergedContent;
      } else {
        mergedFiles[path] = res.mergedContent;
      }
    }
  }

  const conflictPaths = Object.keys(conflicts);
  if (conflictPaths.length > 0) {
    const next = withUndo(repo, `Start merge ${sourceBranchName} into ${targetBranchName}`, (draft) => {
      draft.workingTree = { ...mergedFiles };
      draft.stagingIndex = { ...oursFiles };
      draft.mergeState = {
        inProgress: true,
        mode: 'merge',
        sourceBranch: sourceBranchName,
        sourceCommitId,
        targetBranch: targetBranchName,
        conflicts,
      };
    });
    return {
      repo: next,
      ok: false,
      message: `Merge conflict in ${conflictPaths.length} file(s): ${conflictPaths.join(', ')}. Open the Merge Conflict Resolver to finish.`,
    };
  }

  // Clean merge commit!
  const now = Date.now();
  const summary = `Merge branch '${sourceBranchName}' into ${targetBranchName}`;
  const sha = generateSha(`${summary}|${now}|${targetCommitId}|${sourceCommitId}`);
  const mergeCommit: GitCommit = {
    id: sha,
    shortId: sha.slice(0, 7),
    summary,
    body: '',
    author: repo.currentUser,
    timestamp: now,
    parents: [targetCommitId, sourceCommitId],
    files: mergedFiles,
  };

  const next = withUndo(repo, `Merge ${sourceBranchName} into ${targetBranchName}`, (draft) => {
    draft.commits[sha] = mergeCommit;
    draft.branches[targetBranchName].commitId = sha;
    draft.workingTree = { ...mergedFiles };
    draft.stagingIndex = { ...mergedFiles };
  });

  return {
    repo: next,
    ok: true,
    message: `Merged '${sourceBranchName}' into '${targetBranchName}' (${mergeCommit.shortId})`,
  };
}

export function updateConflictBlockChoice(
  repo: RepoState,
  path: string,
  blockId: string,
  choice: 'ours' | 'theirs' | 'both'
): RepoState {
  if (!repo.mergeState || !repo.mergeState.conflicts[path]) return repo;
  const next: RepoState = structuredClone(repo);
  const file = next.mergeState!.conflicts[path];
  file.blocks = file.blocks.map((b) => (b.id === blockId ? { ...b, choice } : b));
  file.resolvedContent = renderResolvedBlocks(file.blocks);
  next.workingTree[path] = file.resolvedContent;
  return next;
}

export function updateAllConflictBlocksChoice(
  repo: RepoState,
  path: string,
  choice: 'ours' | 'theirs' | 'both'
): RepoState {
  if (!repo.mergeState || !repo.mergeState.conflicts[path]) return repo;
  const next: RepoState = structuredClone(repo);
  const file = next.mergeState!.conflicts[path];
  file.blocks = file.blocks.map((b) => (b.type === 'conflict' ? { ...b, choice } : b));
  file.resolvedContent = renderResolvedBlocks(file.blocks);
  next.workingTree[path] = file.resolvedContent;
  return next;
}

export function updateConflictManualText(
  repo: RepoState,
  path: string,
  content: string
): RepoState {
  if (!repo.mergeState || !repo.mergeState.conflicts[path]) return repo;
  const next: RepoState = structuredClone(repo);
  next.mergeState!.conflicts[path].resolvedContent = content;
  next.workingTree[path] = content;
  return next;
}

export function markConflictResolved(repo: RepoState, path: string): GitActionResult {
  if (!repo.mergeState || !repo.mergeState.conflicts[path]) {
    return { repo, ok: false, message: 'No conflict found for file.' };
  }
  const next = withUndo(repo, `Resolve conflict in ${path}`, (draft) => {
    const file = draft.mergeState!.conflicts[path];
    file.resolved = true;
    draft.workingTree[path] = file.resolvedContent;
    draft.stagingIndex[path] = file.resolvedContent;
  });
  return { repo: next, ok: true, message: `Marked ${path} as resolved and staged.` };
}

export function abortMerge(repo: RepoState): GitActionResult {
  if (!repo.mergeState?.inProgress) {
    return { repo, ok: false, message: 'No merge in progress.' };
  }
  const headFiles = getHeadFiles(repo);
  const next = withUndo(repo, 'Abort merge', (draft) => {
    draft.mergeState = null;
    draft.workingTree = { ...headFiles };
    draft.stagingIndex = { ...headFiles };
  });
  return { repo: next, ok: true, message: 'Merge aborted and working tree restored.' };
}

// --- Rebase, Cherry-Pick, Revert, Reset ---

export function rebaseOnto(repo: RepoState, ontoBranchName: string): GitActionResult {
  if (repo.head.type !== 'branch') {
    return { repo, ok: false, message: 'Checkout a local branch before rebasing.' };
  }
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Working tree must be clean before rebasing.' };
  }
  const currentBranch = repo.head.ref;
  if (currentBranch === ontoBranchName) {
    return { repo, ok: false, message: 'Cannot rebase a branch onto itself.' };
  }

  const ontoId =
    repo.branches[ontoBranchName]?.commitId ?? repo.remoteBranches[ontoBranchName]?.commitId;
  const currentId = repo.branches[currentBranch].commitId;
  if (!ontoId || !repo.commits[ontoId]) {
    return { repo, ok: false, message: `Branch '${ontoBranchName}' not found.` };
  }

  const baseId = findMergeBase(repo, currentId, ontoId);
  if (baseId === ontoId) {
    return { repo, ok: true, message: `'${currentBranch}' is already based on '${ontoBranchName}'.` };
  }

  // Collect linear chain of commits on currentBranch since baseId
  const toReplay: GitCommit[] = [];
  let cursor: string | undefined = currentId;
  while (cursor && cursor !== baseId) {
    const c: GitCommit | undefined = repo.commits[cursor];
    if (!c) break;
    toReplay.unshift(c);
    cursor = c.parents[0];
  }

  const next = withUndo(repo, `Rebase ${currentBranch} onto ${ontoBranchName}`, (draft) => {
    let parentId = ontoId;
    let parentFiles = { ...draft.commits[parentId].files };
    let tick = Date.now();

    for (const orig of toReplay) {
      const origParentFiles = orig.parents[0] ? draft.commits[orig.parents[0]]?.files ?? {} : {};
      const nextFiles = { ...parentFiles };
      const changes = diffTrees(origParentFiles, orig.files);
      for (const ch of changes) {
        if (ch.status === 'deleted') {
          delete nextFiles[ch.path];
        } else {
          const merged = threeWayMergeText(origParentFiles[ch.path] ?? '', nextFiles[ch.path] ?? '', ch.newContent);
          nextFiles[ch.path] = merged.mergedContent;
        }
      }
      tick += 500;
      const newSha = generateSha(`rebase|${orig.id}|${parentId}|${tick}`);
      draft.commits[newSha] = {
        ...orig,
        id: newSha,
        shortId: newSha.slice(0, 7),
        parents: [parentId],
        timestamp: tick,
        files: nextFiles,
      };
      parentId = newSha;
      parentFiles = nextFiles;
    }

    draft.branches[currentBranch].commitId = parentId;
    draft.workingTree = { ...parentFiles };
    draft.stagingIndex = { ...parentFiles };
  });

  return {
    repo: next,
    ok: true,
    message: `Rebased ${toReplay.length} commit(s) of '${currentBranch}' onto '${ontoBranchName}'`,
  };
}

export function cherryPickCommit(repo: RepoState, commitId: string): GitActionResult {
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Commit or stash working tree changes before cherry-picking.' };
  }
  const target = repo.commits[commitId];
  const headId = getHeadCommitId(repo);
  if (!target || !headId) return { repo, ok: false, message: 'Commit or HEAD not found.' };

  const parentFiles = target.parents[0] ? repo.commits[target.parents[0]]?.files ?? {} : {};
  const headFiles = { ...repo.commits[headId].files };
  const changes = diffTrees(parentFiles, target.files);

  for (const ch of changes) {
    if (ch.status === 'deleted') {
      delete headFiles[ch.path];
    } else {
      const merged = threeWayMergeText(parentFiles[ch.path] ?? '', headFiles[ch.path] ?? '', ch.newContent);
      headFiles[ch.path] = merged.mergedContent;
    }
  }

  const now = Date.now();
  const sha = generateSha(`cherry-pick|${commitId}|${headId}|${now}`);
  const newCommit: GitCommit = {
    id: sha,
    shortId: sha.slice(0, 7),
    summary: target.summary,
    body: `${target.body ? target.body + '\n\n' : ''}(cherry picked from commit ${target.shortId})`,
    author: repo.currentUser,
    timestamp: now,
    parents: [headId],
    files: headFiles,
  };

  const next = withUndo(repo, `Cherry-pick ${target.shortId}`, (draft) => {
    draft.commits[sha] = newCommit;
    if (draft.head.type === 'branch') {
      draft.branches[draft.head.ref].commitId = sha;
    } else {
      draft.head = { type: 'detached', commitId: sha };
    }
    draft.workingTree = { ...headFiles };
    draft.stagingIndex = { ...headFiles };
  });

  return {
    repo: next,
    ok: true,
    message: `Cherry-picked ${target.shortId} as ${newCommit.shortId}`,
  };
}

export function revertCommit(repo: RepoState, commitId: string): GitActionResult {
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Clean working tree required before reverting a commit.' };
  }
  const target = repo.commits[commitId];
  const headId = getHeadCommitId(repo);
  if (!target || !headId) return { repo, ok: false, message: 'Commit not found.' };

  const parentFiles = target.parents[0] ? repo.commits[target.parents[0]]?.files ?? {} : {};
  const headFiles = { ...repo.commits[headId].files };
  const changes = diffTrees(target.files, parentFiles); // inverse delta!

  for (const ch of changes) {
    if (ch.status === 'deleted') {
      delete headFiles[ch.path];
    } else {
      const merged = threeWayMergeText(target.files[ch.path] ?? '', headFiles[ch.path] ?? '', ch.newContent);
      headFiles[ch.path] = merged.mergedContent;
    }
  }

  const now = Date.now();
  const summary = `Revert "${target.summary}"`;
  const sha = generateSha(`revert|${commitId}|${headId}|${now}`);
  const revertC: GitCommit = {
    id: sha,
    shortId: sha.slice(0, 7),
    summary,
    body: `This reverts commit ${target.id}.`,
    author: repo.currentUser,
    timestamp: now,
    parents: [headId],
    files: headFiles,
  };

  const next = withUndo(repo, `Revert ${target.shortId}`, (draft) => {
    draft.commits[sha] = revertC;
    if (draft.head.type === 'branch') {
      draft.branches[draft.head.ref].commitId = sha;
    } else {
      draft.head = { type: 'detached', commitId: sha };
    }
    draft.workingTree = { ...headFiles };
    draft.stagingIndex = { ...headFiles };
  });

  return { repo: next, ok: true, message: `Created revert commit ${revertC.shortId}` };
}

export function resetBranch(
  repo: RepoState,
  targetCommitId: string,
  mode: 'soft' | 'mixed' | 'hard'
): GitActionResult {
  const target = repo.commits[targetCommitId];
  if (!target) return { repo, ok: false, message: 'Target commit not found.' };

  const next = withUndo(repo, `Reset (${mode}) to ${target.shortId}`, (draft) => {
    if (draft.head.type === 'branch') {
      draft.branches[draft.head.ref].commitId = targetCommitId;
    } else {
      draft.head = { type: 'detached', commitId: targetCommitId };
    }
    if (mode === 'mixed') {
      draft.stagingIndex = { ...target.files };
    } else if (mode === 'hard') {
      draft.stagingIndex = { ...target.files };
      draft.workingTree = { ...target.files };
      draft.mergeState = null;
    }
  });

  return {
    repo: next,
    ok: true,
    message: `HEAD is now at ${target.shortId} (${mode} reset)`,
  };
}

// --- Stashes ---

export function stashChanges(repo: RepoState, message?: string): GitActionResult {
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (!hasAnyChanges) {
    return { repo, ok: false, message: 'No local changes to stash.' };
  }
  const headId = getHeadCommitId(repo);
  if (!headId) return { repo, ok: false, message: 'No HEAD commit.' };

  const branchName = repo.head.type === 'branch' ? repo.head.ref : 'detached';
  const headFiles = repo.commits[headId].files;
  const stashEntry: GitStash = {
    id: `stash-${Date.now()}`,
    index: 0,
    message: message?.trim() || `WIP on ${branchName}: ${repo.commits[headId].summary}`,
    branchName,
    baseCommitId: headId,
    timestamp: Date.now(),
    workingFiles: { ...repo.workingTree },
    stagedFiles: { ...repo.stagingIndex },
  };

  const next = withUndo(repo, `Stash changes on ${branchName}`, (draft) => {
    draft.stashes = [stashEntry, ...draft.stashes].map((s, i) => ({ ...s, index: i }));
    draft.workingTree = { ...headFiles };
    draft.stagingIndex = { ...headFiles };
    draft.mergeState = null;
  });

  return { repo: next, ok: true, message: `Saved working directory to stash@{0}` };
}

export function applyStash(repo: RepoState, stashId: string, dropAfter: boolean): GitActionResult {
  const stash = repo.stashes.find((s) => s.id === stashId);
  if (!stash) return { repo, ok: false, message: 'Stash entry not found.' };

  const baseFiles = repo.commits[stash.baseCommitId]?.files ?? {};
  const changes = diffTrees(baseFiles, stash.workingFiles);

  const next = withUndo(repo, `${dropAfter ? 'Pop' : 'Apply'} stash@{${stash.index}}`, (draft) => {
    for (const ch of changes) {
      if (ch.status === 'deleted') {
        delete draft.workingTree[ch.path];
      } else {
        const merged = threeWayMergeText(
          baseFiles[ch.path] ?? '',
          draft.workingTree[ch.path] ?? '',
          ch.newContent
        );
        draft.workingTree[ch.path] = merged.mergedContent;
      }
    }
    if (dropAfter) {
      draft.stashes = draft.stashes
        .filter((s) => s.id !== stashId)
        .map((s, i) => ({ ...s, index: i }));
    }
  });

  return {
    repo: next,
    ok: true,
    message: dropAfter
      ? `Popped stash@{${stash.index}} into working tree`
      : `Applied stash@{${stash.index}} into working tree`,
  };
}

export function dropStash(repo: RepoState, stashId: string): GitActionResult {
  const stash = repo.stashes.find((s) => s.id === stashId);
  if (!stash) return { repo, ok: false, message: 'Stash entry not found.' };

  const next = withUndo(repo, `Drop stash@{${stash.index}}`, (draft) => {
    draft.stashes = draft.stashes
      .filter((s) => s.id !== stashId)
      .map((s, i) => ({ ...s, index: i }));
  });
  return { repo: next, ok: true, message: `Dropped stash@{${stash.index}}` };
}

// --- Tags ---

export function createTag(
  repo: RepoState,
  name: string,
  commitId: string,
  message?: string
): GitActionResult {
  const clean = name.trim().replace(/\s+/g, '-');
  if (!clean) return { repo, ok: false, message: 'Tag name is required.' };
  if (repo.tags[clean]) return { repo, ok: false, message: `Tag '${clean}' already exists.` };
  if (!repo.commits[commitId]) return { repo, ok: false, message: 'Commit not found.' };

  const next = withUndo(repo, `Create tag ${clean}`, (draft) => {
    draft.tags[clean] = {
      name: clean,
      commitId,
      message: message?.trim(),
      createdAt: Date.now(),
    };
  });
  return { repo: next, ok: true, message: `Created tag '${clean}' at ${commitId.slice(0, 7)}` };
}

export function deleteTag(repo: RepoState, name: string): GitActionResult {
  if (!repo.tags[name]) return { repo, ok: false, message: `Tag '${name}' not found.` };
  const next = withUndo(repo, `Delete tag ${name}`, (draft) => {
    delete draft.tags[name];
  });
  return { repo: next, ok: true, message: `Deleted tag '${name}'` };
}

// --- Remote Fetch / Pull / Push ---

export function fetchRemote(repo: RepoState): GitActionResult {
  if (repo.pendingRemoteCommits.length === 0 && Object.keys(repo.pendingRemoteRefs).length === 0) {
    return { repo, ok: true, message: 'Fetched origin — everything up to date.' };
  }

  const fetchedCount = repo.pendingRemoteCommits.length;
  const next = withUndo(repo, 'Fetch from origin', (draft) => {
    for (const c of draft.pendingRemoteCommits) {
      draft.commits[c.id] = c;
    }
    for (const [fullName, commitId] of Object.entries(draft.pendingRemoteRefs)) {
      const [remote, ...rest] = fullName.split('/');
      const name = rest.join('/');
      draft.remoteBranches[fullName] = { remote, name, fullName, commitId };
    }
    draft.pendingRemoteCommits = [];
    draft.pendingRemoteRefs = {};
  });

  return {
    repo: next,
    ok: true,
    message: `Fetched ${fetchedCount} new commit(s) from origin.`,
  };
}

export function pullBranch(repo: RepoState): GitActionResult {
  if (repo.head.type !== 'branch') {
    return { repo, ok: false, message: 'Cannot pull in detached HEAD state.' };
  }
  const fetched = fetchRemote(repo);
  const currentBranch = fetched.repo.branches[fetched.repo.head.type === 'branch' ? fetched.repo.head.ref : ''];
  if (!currentBranch) return { repo: fetched.repo, ok: false, message: 'Current branch not found.' };

  const upstream = currentBranch.upstream ?? `origin/${currentBranch.name}`;
  if (!fetched.repo.remoteBranches[upstream]) {
    return {
      repo: fetched.repo,
      ok: true,
      message: `No upstream tracking branch '${upstream}' found on origin.`,
    };
  }

  const mergeRes = mergeBranch(fetched.repo, upstream);
  if (mergeRes.message.includes('Already up to date')) {
    return { repo: mergeRes.repo, ok: true, message: `Pull complete — '${currentBranch.name}' is up to date with ${upstream}.` };
  }
  return mergeRes;
}

export function pushBranch(repo: RepoState): GitActionResult {
  if (repo.head.type !== 'branch') {
    return { repo, ok: false, message: 'Checkout a branch before pushing.' };
  }
  const branchName = repo.head.ref;
  const local = repo.branches[branchName];
  const remoteFull = local.upstream ?? `origin/${branchName}`;
  const existingRemote = repo.remoteBranches[remoteFull];

  if (existingRemote && existingRemote.commitId === local.commitId) {
    return { repo, ok: true, message: `Everything up to date on ${remoteFull}.` };
  }

  if (existingRemote && !isAncestor(repo, existingRemote.commitId, local.commitId)) {
    return {
      repo,
      ok: false,
      message: `Push rejected: '${remoteFull}' has commits you do not have locally. Pull first.`,
    };
  }

  const next = withUndo(repo, `Push ${branchName} to ${remoteFull}`, (draft) => {
    draft.branches[branchName].upstream = remoteFull;
    draft.remoteBranches[remoteFull] = {
      remote: 'origin',
      name: branchName,
      fullName: remoteFull,
      commitId: local.commitId,
    };
  });

  return {
    repo: next,
    ok: true,
    message: `Pushed '${branchName}' -> ${remoteFull} (${local.commitId.slice(0, 7)})`,
  };
}

export function mergePullRequest(repo: RepoState, prId: number): GitActionResult {
  const pr = repo.pullRequests.find((p) => p.id === prId);
  if (!pr || pr.status !== 'open') {
    return { repo, ok: false, message: 'Pull request is not open.' };
  }
  // Switch to target branch if needed
  let workingRepo = repo;
  if (workingRepo.head.type !== 'branch' || workingRepo.head.ref !== pr.targetBranch) {
    const co = checkoutBranch(workingRepo, pr.targetBranch);
    if (!co.ok) return co;
    workingRepo = co.repo;
  }

  const merged = mergeBranch(workingRepo, pr.sourceBranch);
  if (!merged.ok) return merged;

  const updated: RepoState = structuredClone(merged.repo);
  updated.pullRequests = updated.pullRequests.map((p) =>
    p.id === prId ? { ...p, status: 'merged' } : p
  );
  return {
    repo: updated,
    ok: true,
    message: `Merged PR #${pr.id}: ${pr.title} into ${pr.targetBranch}`,
  };
}

// --- Integrated Git CLI Interpreter ---

export function runGitCommand(repo: RepoState, rawInput: string): GitActionResult {
  const trimmed = rawInput.trim();
  if (!trimmed) return { repo, ok: true, message: '' };

  // Tokenize respecting single and double quotes
  const tokens: string[] = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }

  if (tokens[0] === 'help') {
    return {
      repo,
      ok: true,
      message: [
        'Available commands:',
        '  git status                     Show working tree & staged status',
        '  git log [-n 8]                 Show recent commit history',
        '  git branch [name] [-d name]    List, create, or delete branches',
        '  git checkout [-b] <ref>        Switch branches or create new branch',
        '  git add <file | .>             Stage file(s) for commit',
        '  git reset [HEAD <file>]        Unstage files or reset (--soft/--hard <sha>)',
        '  git commit -m "message"        Record staged changes to repository',
        '  git merge <branch>             Merge branch into current HEAD',
        '  git rebase <branch>            Rebase current branch onto target',
        '  git cherry-pick <sha>          Apply commit changes onto current HEAD',
        '  git stash [pop | list]         Stash or pop working directory changes',
        '  git tag [name]                 List or create tag on HEAD',
        '  git fetch | git pull | git push Sync with origin remote',
        '  clear                          Clear terminal history',
      ].join('\n'),
    };
  }

  if (tokens[0] !== 'git') {
    return {
      repo,
      ok: false,
      message: `Command not found: ${tokens[0]}. Try 'git status' or 'help'.`,
    };
  }

  const sub = tokens[1];
  const args = tokens.slice(2);

  switch (sub) {
    case 'status': {
      const { staged, unstaged } = getWorkingChanges(repo);
      const branchLabel =
        repo.head.type === 'branch'
          ? `On branch ${repo.head.ref}`
          : `HEAD detached at ${repo.head.commitId.slice(0, 7)}`;
      const lines = [branchLabel];
      if (repo.mergeState?.inProgress) {
        lines.push(`You have unmerged paths (merging ${repo.mergeState.sourceBranch}).`);
      }
      if (staged.length > 0) {
        lines.push('\nChanges to be committed:');
        for (const f of staged) lines.push(`  ${f.status.padEnd(10)} ${f.path}`);
      }
      if (unstaged.length > 0) {
        lines.push('\nChanges not staged for commit:');
        for (const f of unstaged) lines.push(`  ${f.status.padEnd(10)} ${f.path}`);
      }
      if (staged.length === 0 && unstaged.length === 0 && !repo.mergeState?.inProgress) {
        lines.push('nothing to commit, working tree clean');
      }
      return { repo, ok: true, message: lines.join('\n') };
    }

    case 'log': {
      const limitIdx = args.indexOf('-n');
      const limit = limitIdx !== -1 ? Math.max(1, parseInt(args[limitIdx + 1] || '8', 10)) : 10;

      // Support single-file history: `git log -- <file>` or `git log <file>`
      const dashDashIdx = args.indexOf('--');
      let filePathArg: string | null = null;
      if (dashDashIdx !== -1 && args[dashDashIdx + 1]) {
        filePathArg = args[dashDashIdx + 1];
      } else {
        const positional = args.filter(
          (a, i) => !a.startsWith('-') && !(limitIdx !== -1 && i === limitIdx + 1)
        );
        if (positional.length > 0) {
          const allPaths = getAllRepoFilePaths(repo);
          if (allPaths.includes(positional[0])) {
            filePathArg = positional[0];
          }
        }
      }

      if (filePathArg) {
        const report = getFileHistory(repo, filePathArg);
        if (report.entries.length === 0) {
          return { repo, ok: true, message: `No commit history found for '${filePathArg}'.` };
        }
        const header = `${report.path} — ${report.totalCommits} commit(s), +${report.totalAdditions} -${report.totalDeletions}, ${report.contributors.length} contributor(s)`;
        const rows = report.entries.slice(0, limit).map((e) => {
          const glyph = e.status === 'added' ? 'A' : e.status === 'deleted' ? 'D' : 'M';
          return `${e.commit.shortId}  [${glyph}]  +${e.additions}/-${e.deletions}  ${e.commit.summary}  (${e.commit.author.name})`;
        });
        return { repo, ok: true, message: [header, '─'.repeat(Math.min(header.length, 72)), ...rows].join('\n') };
      }

      const headId = getHeadCommitId(repo);
      const lines: string[] = [];
      const visited = new Set<string>();
      const queue = headId ? [headId] : [];
      while (queue.length > 0 && lines.length < limit) {
        const id = queue.shift()!;
        if (visited.has(id) || !repo.commits[id]) continue;
        visited.add(id);
        const c = repo.commits[id];
        lines.push(`${c.shortId}  ${c.summary}  (${c.author.name})`);
        for (const p of c.parents) queue.push(p);
      }
      return { repo, ok: true, message: lines.join('\n') || 'No commits yet.' };
    }

    case 'branch': {
      if (args.length === 0) {
        const active = repo.head.type === 'branch' ? repo.head.ref : '';
        const list = Object.keys(repo.branches)
          .sort()
          .map((b) => `${b === active ? '* ' : '  '}${b}`);
        return { repo, ok: true, message: list.join('\n') };
      }
      if ((args[0] === '-d' || args[0] === '-D') && args[1]) {
        return deleteBranch(repo, args[1]);
      }
      return createBranch(repo, args[0], undefined, false);
    }

    case 'checkout':
    case 'switch': {
      if ((args[0] === '-b' || args[0] === '-c') && args[1]) {
        return createBranch(repo, args[1], undefined, true);
      }
      if (!args[0]) return { repo, ok: false, message: 'Usage: git checkout [-b] <branch|sha>' };
      if (repo.branches[args[0]] || repo.remoteBranches[args[0]]) {
        return checkoutBranch(repo, args[0]);
      }
      const matchCommit = Object.values(repo.commits).find(
        (c) => c.id === args[0] || c.shortId === args[0] || c.id.startsWith(args[0])
      );
      if (matchCommit) return checkoutCommit(repo, matchCommit.id);
      return { repo, ok: false, message: `pathspec '${args[0]}' did not match any branch or commit` };
    }

    case 'add': {
      if (!args[0]) return { repo, ok: false, message: 'Usage: git add <file | .>' };
      if (args[0] === '.' || args[0] === '-A' || args[0] === '--all') {
        return stageAll(repo);
      }
      return stageFile(repo, args[0]);
    }

    case 'commit': {
      const mIdx = args.indexOf('-m');
      const amend = args.includes('--amend');
      const autoStage = args.includes('-a') || args.includes('-am');
      let msg = mIdx !== -1 ? args[mIdx + 1] : '';
      if (!msg && args.includes('-am')) {
        msg = args[args.indexOf('-am') + 1] ?? '';
      }
      if (!msg && amend) {
        const hid = getHeadCommitId(repo);
        msg = hid ? repo.commits[hid]?.summary ?? '' : '';
      }
      return createCommit(repo, msg, '', { amend, autoStage });
    }

    case 'merge': {
      if (args[0] === '--abort') return abortMerge(repo);
      if (!args[0]) return { repo, ok: false, message: 'Usage: git merge <branch>' };
      return mergeBranch(repo, args[0]);
    }

    case 'rebase': {
      if (!args[0]) return { repo, ok: false, message: 'Usage: git rebase <branch>' };
      return rebaseOnto(repo, args[0]);
    }

    case 'cherry-pick': {
      if (!args[0]) return { repo, ok: false, message: 'Usage: git cherry-pick <sha>' };
      const matchCommit = Object.values(repo.commits).find(
        (c) => c.id === args[0] || c.shortId === args[0] || c.id.startsWith(args[0])
      );
      if (!matchCommit) return { repo, ok: false, message: `bad revision '${args[0]}'` };
      return cherryPickCommit(repo, matchCommit.id);
    }

    case 'revert': {
      if (!args[0]) return { repo, ok: false, message: 'Usage: git revert <sha>' };
      const matchCommit = Object.values(repo.commits).find(
        (c) => c.id === args[0] || c.shortId === args[0] || c.id.startsWith(args[0])
      );
      if (!matchCommit) return { repo, ok: false, message: `bad revision '${args[0]}'` };
      return revertCommit(repo, matchCommit.id);
    }

    case 'reset': {
      if (args.length === 0 || (args[0] === 'HEAD' && !args[1])) {
        return unstageAll(repo);
      }
      if (args[0] === 'HEAD' && args[1]) {
        return unstageFile(repo, args[1]);
      }
      const mode: 'soft' | 'mixed' | 'hard' = args.includes('--hard')
        ? 'hard'
        : args.includes('--soft')
          ? 'soft'
          : 'mixed';
      const refArg = args.find((a) => !a.startsWith('-')) ?? 'HEAD';
      let targetId: string | null = null;
      if (refArg === 'HEAD~1' || refArg === 'HEAD^') {
        const hid = getHeadCommitId(repo);
        targetId = hid ? repo.commits[hid]?.parents[0] ?? null : null;
      } else if (refArg === 'HEAD') {
        targetId = getHeadCommitId(repo);
      } else {
        targetId =
          repo.branches[refArg]?.commitId ??
          Object.values(repo.commits).find((c) => c.id.startsWith(refArg))?.id ??
          null;
      }
      if (!targetId) return { repo, ok: false, message: `Cannot resolve '${refArg}'` };
      return resetBranch(repo, targetId, mode);
    }

    case 'stash': {
      if (args[0] === 'list') {
        if (repo.stashes.length === 0) return { repo, ok: true, message: 'No stashes saved.' };
        return {
          repo,
          ok: true,
          message: repo.stashes.map((s) => `stash@{${s.index}}: ${s.message}`).join('\n'),
        };
      }
      if (args[0] === 'pop') {
        if (repo.stashes.length === 0) return { repo, ok: false, message: 'No stash entries found.' };
        return applyStash(repo, repo.stashes[0].id, true);
      }
      if (args[0] === 'apply') {
        if (repo.stashes.length === 0) return { repo, ok: false, message: 'No stash entries found.' };
        return applyStash(repo, repo.stashes[0].id, false);
      }
      if (args[0] === 'drop') {
        if (repo.stashes.length === 0) return { repo, ok: false, message: 'No stash entries found.' };
        return dropStash(repo, repo.stashes[0].id);
      }
      const mIdx = args.indexOf('-m');
      return stashChanges(repo, mIdx !== -1 ? args[mIdx + 1] : undefined);
    }

    case 'tag': {
      if (args.length === 0) {
        const list = Object.keys(repo.tags).sort();
        return { repo, ok: true, message: list.join('\n') || 'No tags yet.' };
      }
      if (args[0] === '-d' && args[1]) return deleteTag(repo, args[1]);
      const headId = getHeadCommitId(repo);
      if (!headId) return { repo, ok: false, message: 'No HEAD commit.' };
      return createTag(repo, args[0], headId);
    }

    case 'fetch':
      return fetchRemote(repo);
    case 'pull':
      return pullBranch(repo);
    case 'push':
      return pushBranch(repo);

    default:
      return {
        repo,
        ok: false,
        message: `git: '${sub ?? ''}' is not a supported command. Type 'help' to see available commands.`,
      };
  }
}

/* -------------------------------------------------------------------------- */
/* Interactive Rebase, Drop / Reorder Commit, Patch Export & Conflict Preview */
/* -------------------------------------------------------------------------- */

export type RebaseAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';

export interface InteractiveRebaseItem {
  commitId: string;
  action: RebaseAction;
  summary: string;
  body: string;
}

/**
 * Returns the linear first-parent commits strictly after `baseCommitId` up to HEAD,
 * ordered oldest -> newest. Returns [] if `baseCommitId` is not a linear ancestor of HEAD.
 */
export function getLinearChildrenOfCommit(repo: RepoState, baseCommitId: string): GitCommit[] {
  const headId = getHeadCommitId(repo);
  if (!headId || headId === baseCommitId) return [];
  const chain: GitCommit[] = [];
  let cursor: string | undefined = headId;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    if (cursor === baseCommitId) {
      return chain.reverse();
    }
    const c: GitCommit | undefined = repo.commits[cursor];
    if (!c) return [];
    chain.push(c);
    cursor = c.parents[0];
  }
  return [];
}

function applyCommitDeltaToTree(
  baseTree: Record<string, string>,
  commitParentTree: Record<string, string>,
  commitTree: Record<string, string>
): Record<string, string> {
  const nextTree: Record<string, string> = { ...baseTree };
  const allPaths = new Set([
    ...Object.keys(commitParentTree),
    ...Object.keys(commitTree),
  ]);

  for (const filePath of allPaths) {
    const hadInParent = Object.prototype.hasOwnProperty.call(commitParentTree, filePath);
    const hasInCommit = Object.prototype.hasOwnProperty.call(commitTree, filePath);
    const parentVal = commitParentTree[filePath] ?? '';
    const commitVal = commitTree[filePath] ?? '';

    if (hadInParent && hasInCommit && parentVal === commitVal) {
      continue;
    }
    if (!hasInCommit && hadInParent) {
      delete nextTree[filePath];
      continue;
    }
    if (!hadInParent && hasInCommit) {
      nextTree[filePath] = commitVal;
      continue;
    }
    const curVal = nextTree[filePath];
    if (curVal === undefined || curVal === parentVal) {
      nextTree[filePath] = commitVal;
    } else if (curVal !== commitVal) {
      const merged = threeWayMergeText(parentVal, curVal, commitVal);
      nextTree[filePath] = renderResolvedBlocks(merged.blocks);
    }
  }

  return nextTree;
}

export function interactiveRebase(
  repo: RepoState,
  baseCommitId: string,
  plan: InteractiveRebaseItem[]
): GitActionResult {
  if (repo.mergeState?.inProgress) {
    return { repo, ok: false, message: 'Finish or abort the active merge before rebasing.' };
  }
  const { hasAnyChanges } = getWorkingChanges(repo);
  if (hasAnyChanges) {
    return { repo, ok: false, message: 'Commit or stash working tree changes before rewriting history.' };
  }
  const baseCommit = repo.commits[baseCommitId];
  if (!baseCommit) {
    return { repo, ok: false, message: 'Base commit not found.' };
  }

  let runningParentId = baseCommitId;
  let runningFiles: Record<string, string> = { ...baseCommit.files };
  const createdCommits: GitCommit[] = [];
  let droppedCount = 0;
  let squashedCount = 0;

  for (let i = 0; i < plan.length; i += 1) {
    const item = plan[i];
    const orig = repo.commits[item.commitId];
    if (!orig) continue;

    if (item.action === 'drop') {
      droppedCount += 1;
      continue;
    }

    const origParentFiles = orig.parents[0]
      ? repo.commits[orig.parents[0]]?.files ?? {}
      : {};
    runningFiles = applyCommitDeltaToTree(runningFiles, origParentFiles, orig.files);

    if ((item.action === 'squash' || item.action === 'fixup') && createdCommits.length > 0) {
      const prev = createdCommits[createdCommits.length - 1];
      const mergedSummary = item.action === 'squash' ? prev.summary : prev.summary;
      const mergedBody =
        item.action === 'squash'
          ? [prev.body, item.summary.trim() || orig.summary, item.body.trim()]
              .filter(Boolean)
              .join('\n\n')
          : prev.body;
      const newSha = generateSha(
        `rebase-sq|${runningParentId}|${mergedSummary}|${i}|${Date.now()}`
      );
      const updatedPrev: GitCommit = {
        ...prev,
        id: newSha,
        shortId: newSha.slice(0, 7),
        summary: mergedSummary,
        body: mergedBody,
        files: { ...runningFiles },
      };
      createdCommits[createdCommits.length - 1] = updatedPrev;
      runningParentId = newSha;
      squashedCount += 1;
      continue;
    }

    const nextSummary =
      item.action === 'reword' && item.summary.trim() ? item.summary.trim() : orig.summary;
    const nextBody = item.action === 'reword' ? item.body.trim() : orig.body;
    const newSha = generateSha(
      `rebase|${runningParentId}|${orig.id}|${nextSummary}|${i}|${Date.now()}`
    );
    const replayed: GitCommit = {
      id: newSha,
      shortId: newSha.slice(0, 7),
      summary: nextSummary,
      body: nextBody,
      author: orig.author,
      timestamp: orig.timestamp,
      parents: [runningParentId],
      files: { ...runningFiles },
    };
    createdCommits.push(replayed);
    runningParentId = newSha;
  }

  const next = withUndo(repo, `Interactive rebase onto ${baseCommit.shortId}`, (draft) => {
    for (const c of createdCommits) {
      draft.commits[c.id] = c;
    }
    if (draft.head.type === 'branch') {
      draft.branches[draft.head.ref].commitId = runningParentId;
    } else {
      draft.head = { type: 'detached', commitId: runningParentId };
    }
    const tipFiles = draft.commits[runningParentId]?.files ?? {};
    draft.workingTree = { ...tipFiles };
    draft.stagingIndex = { ...tipFiles };
  });

  const parts = [`${createdCommits.length} kept`];
  if (squashedCount > 0) parts.push(`${squashedCount} squashed`);
  if (droppedCount > 0) parts.push(`${droppedCount} dropped`);

  return {
    repo: next,
    ok: true,
    message: `Interactive rebase complete (${parts.join(', ')})`,
  };
}

export function dropCommit(repo: RepoState, commitId: string): GitActionResult {
  const commit = repo.commits[commitId];
  if (!commit) return { repo, ok: false, message: 'Commit not found.' };
  const baseId = commit.parents[0];
  if (!baseId) {
    return { repo, ok: false, message: 'Cannot drop the root commit of the repository.' };
  }
  const chain = getLinearChildrenOfCommit(repo, baseId);
  if (chain.length === 0 || !chain.some((c) => c.id === commitId)) {
    return {
      repo,
      ok: false,
      message: 'Commit must be on the active branch history to be dropped.',
    };
  }
  const plan: InteractiveRebaseItem[] = chain.map((c) => ({
    commitId: c.id,
    action: c.id === commitId ? 'drop' : 'pick',
    summary: c.summary,
    body: c.body,
  }));
  const res = interactiveRebase(repo, baseId, plan);
  if (!res.ok) return res;
  return { ...res, message: `Dropped commit ${commit.shortId} (${commit.summary})` };
}

export function moveCommit(
  repo: RepoState,
  commitId: string,
  direction: 'up' | 'down'
): GitActionResult {
  const commit = repo.commits[commitId];
  if (!commit) return { repo, ok: false, message: 'Commit not found.' };
  const headId = getHeadCommitId(repo);
  if (!headId) return { repo, ok: false, message: 'No HEAD commit.' };

  // Walk up to 60 commits back on first-parent lineage from HEAD
  const lineageNewestFirst: GitCommit[] = [];
  let cursor: string | undefined = headId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor) && lineageNewestFirst.length < 60) {
    seen.add(cursor);
    const c: GitCommit | undefined = repo.commits[cursor];
    if (!c) break;
    lineageNewestFirst.push(c);
    cursor = c.parents[0];
  }
  const lineageOldestFirst = [...lineageNewestFirst].reverse();
  const idx = lineageOldestFirst.findIndex((c) => c.id === commitId);
  if (idx === -1) {
    return { repo, ok: false, message: 'Only commits on the active branch can be reordered.' };
  }

  // 'up' in CommitGraph = newer (higher index in oldest->newest); 'down' = older (lower index)
  const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
  if (swapIdx < 0 || swapIdx >= lineageOldestFirst.length) {
    return {
      repo,
      ok: false,
      message:
        direction === 'up'
          ? 'Commit is already at HEAD (top of branch).'
          : 'Cannot move past the root commit.',
    };
  }

  const lowerIdx = Math.min(idx, swapIdx);
  const baseCommitId = lineageOldestFirst[lowerIdx].parents[0];
  if (!baseCommitId) {
    return { repo, ok: false, message: 'Cannot reorder past the initial root commit.' };
  }

  const reordered = lineageOldestFirst.slice(lowerIdx);
  const relA = idx - lowerIdx;
  const relB = swapIdx - lowerIdx;
  [reordered[relA], reordered[relB]] = [reordered[relB], reordered[relA]];

  const plan: InteractiveRebaseItem[] = reordered.map((c) => ({
    commitId: c.id,
    action: 'pick',
    summary: c.summary,
    body: c.body,
  }));
  const res = interactiveRebase(repo, baseCommitId, plan);
  if (!res.ok) return res;
  return {
    ...res,
    message: `Moved commit ${commit.shortId} ${direction === 'up' ? 'up (newer)' : 'down (older)'}`,
  };
}

export function generateCommitPatch(repo: RepoState, commitId: string): string | null {
  const commit = repo.commits[commitId];
  if (!commit) return null;
  const changes = getCommitDiff(repo, commitId);
  const dateStr = new Date(commit.timestamp).toUTCString();
  const lines: string[] = [
    `From ${commit.id} Mon Sep 17 00:00:00 2001`,
    `From: ${commit.author.name} <${commit.author.email}>`,
    `Date: ${dateStr}`,
    `Subject: [PATCH] ${commit.summary}`,
    '',
  ];
  if (commit.body.trim()) {
    lines.push(commit.body.trim(), '');
  }
  lines.push('---');

  for (const ch of changes) {
    lines.push(` ${ch.path} | +${ch.additions} -${ch.deletions}`);
  }
  lines.push('');

  for (const ch of changes) {
    const fd = computeFileDiff(ch.path, ch.oldContent, ch.newContent, ch.status, 3);
    lines.push(`diff --git a/${ch.path} b/${ch.path}`);
    lines.push(ch.status === 'added' ? '--- /dev/null' : `--- a/${ch.path}`);
    lines.push(ch.status === 'deleted' ? '+++ /dev/null' : `+++ b/${ch.path}`);
    for (const h of fd.hunks) {
      lines.push(h.header);
      for (const l of h.lines) {
        const prefix = l.type === 'add' ? '+' : l.type === 'delete' ? '-' : ' ';
        lines.push(`${prefix}${l.content}`);
      }
    }
  }
  lines.push('-- ', 'Gitdrasil patch export', '');
  return lines.join('\n');
}

export function getProactiveConflictFiles(
  repo: RepoState,
  preferredTarget?: string
): { targetBranch: string; files: string[] } | null {
  if (repo.head.type !== 'branch') return null;
  const activeBranch = repo.head.ref;
  const targetBranch =
    preferredTarget && repo.branches[preferredTarget]
      ? preferredTarget
      : repo.branches.main
        ? 'main'
        : repo.branches.master
          ? 'master'
          : null;

  if (!targetBranch || targetBranch === activeBranch) return null;

  const headId = repo.branches[activeBranch]?.commitId;
  const targetId = repo.branches[targetBranch]?.commitId;
  if (!headId || !targetId || headId === targetId) return null;

  // Find nearest common ancestor
  const headAnc = getCommitAncestors(repo, [headId]);
  const queue = [targetId];
  const visited = new Set<string>();
  let mergeBaseId: string | null = null;
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    if (headAnc.has(cur)) {
      mergeBaseId = cur;
      break;
    }
    const c = repo.commits[cur];
    if (c) queue.push(...c.parents);
  }
  if (!mergeBaseId) return null;

  const baseFiles = repo.commits[mergeBaseId]?.files ?? {};
  const targetFiles = repo.commits[targetId]?.files ?? {};
  const localDiff = diffTrees(baseFiles, repo.workingTree);
  const targetDiff = diffTrees(baseFiles, targetFiles);

  const targetChanged = new Set(targetDiff.map((c) => c.path));
  const overlapping = localDiff
    .filter((c) => targetChanged.has(c.path))
    .filter((c) => (repo.workingTree[c.path] ?? '') !== (targetFiles[c.path] ?? ''))
    .map((c) => c.path);

  if (overlapping.length === 0) return null;
  return { targetBranch, files: overlapping };
}

