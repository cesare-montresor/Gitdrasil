import {
  FileChange,
  GitAuthor,
  GitBranch,
  GitCommit,
  GitRemoteBranch,
  GitStash,
  GitTag,
  RepoState,
} from '../git/types';
import { LANE_COLORS } from '../git/graphLayout';

export interface DesktopRuntimeInfo {
  platform: string;
  arch: string;
  version: string;
  homeDir: string;
  gitUserName: string;
  gitUserEmail: string;
}

export interface NativeCommit {
  id: string;
  shortId: string;
  summary: string;
  body: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  parents: string[];
}

export interface NativeBranch {
  name: string;
  commitId: string;
  isRemote: boolean;
  remote?: string | null;
  upstream?: string | null;
}

export interface NativeTag {
  name: string;
  commitId: string;
  message?: string | null;
  createdAt: number;
}

export interface NativeStash {
  index: number;
  message: string;
  commitId: string;
  timestamp: number;
}

export interface NativeFileStatusEntry {
  path: string;
  staged?: string | null;
  unstaged?: string | null;
  conflicted: boolean;
}

export interface NativeRepoSnapshot {
  path: string;
  name: string;
  remoteUrl: string;
  defaultBranch: string;
  currentBranch?: string | null;
  headCommitId?: string | null;
  commits: NativeCommit[];
  branches: NativeBranch[];
  tags: NativeTag[];
  stashes: NativeStash[];
  remotes: string[];
  statuses: NativeFileStatusEntry[];
  headFiles: Record<string, string>;
  indexOverrides?: Record<string, string | null>;
  workingOverrides?: Record<string, string | null>;
  indexFiles?: Record<string, string>;
  workingFiles?: Record<string, string>;
}

export interface NativeGitCommandResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  snapshot?: NativeRepoSnapshot | null;
}

export interface NativeCommitFileChange {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  oldContent: string;
  newContent: string;
  additions: number;
  deletions: number;
}

export interface NativeFileHistoryEntry {
  id: string;
  shortId: string;
  summary: string;
  authorName: string;
  authorEmail: string;
  timestamp: number;
  additions: number;
  deletions: number;
}

interface TauriGlobalWindow extends Window {
  __TAURI__?: {
    core?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
  __TAURI_INTERNALS__?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as TauriGlobalWindow;
  return Boolean(w.__TAURI__?.core?.invoke || w.__TAURI_INTERNALS__?.invoke);
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const w = window as TauriGlobalWindow;
  const fn = w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke;
  if (!fn) {
    throw new Error('Native Git commands require the Gitdrasil desktop app.');
  }
  return fn<T>(cmd, args);
}

export async function getDesktopRuntimeInfo(): Promise<DesktopRuntimeInfo | null> {
  if (!isTauriDesktop()) return null;
  try {
    return await invokeTauri<DesktopRuntimeInfo>('get_desktop_runtime_info');
  } catch {
    return null;
  }
}

export async function pickNativeFolder(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<string | null>('pick_local_folder');
}

export async function readNativeFolderFiles(dirPath: string): Promise<Record<string, string>> {
  return invokeTauri<Record<string, string>>('read_local_folder_files', { dirPath });
}

export async function openNativeRepoSnapshot(path: string): Promise<NativeRepoSnapshot> {
  return invokeTauri<NativeRepoSnapshot>('open_native_git_repo', { path });
}

export async function cloneNativeRepoSnapshot(
  remoteUrl: string,
  destDir: string,
  options?: { shallow?: boolean; sparse?: boolean }
): Promise<NativeRepoSnapshot> {
  return invokeTauri<NativeRepoSnapshot>('clone_native_git_repo', {
    remoteUrl,
    destDir,
    shallow: Boolean(options?.shallow),
    sparse: Boolean(options?.sparse),
  });
}

export async function initNativeRepoSnapshot(
  destDir: string,
  defaultBranch?: string
): Promise<NativeRepoSnapshot> {
  return invokeTauri<NativeRepoSnapshot>('init_native_git_repo', {
    destDir,
    defaultBranch: defaultBranch || 'main',
  });
}

export async function runNativeGitCommand(
  path: string,
  args: string[],
  refreshSnapshot = true
): Promise<NativeGitCommandResult> {
  return invokeTauri<NativeGitCommandResult>('run_native_git_command', {
    path,
    args,
    refreshSnapshot,
  });
}

export async function writeNativeWorkingFile(
  path: string,
  relPath: string,
  content: string
): Promise<NativeRepoSnapshot> {
  return invokeTauri<NativeRepoSnapshot>('write_native_working_file', {
    path,
    relPath,
    content,
  });
}

export async function deleteNativeWorkingFile(
  path: string,
  relPath: string
): Promise<NativeRepoSnapshot> {
  return invokeTauri<NativeRepoSnapshot>('delete_native_working_file', {
    path,
    relPath,
  });
}

export async function getNativeCommitChanges(
  path: string,
  commitId: string
): Promise<FileChange[]> {
  const rows = await invokeTauri<NativeCommitFileChange[]>('get_native_commit_changes', {
    path,
    commitId,
  });
  return rows.map((r) => ({
    path: r.path,
    status: r.status,
    oldContent: r.oldContent,
    newContent: r.newContent,
    additions: r.additions,
    deletions: r.deletions,
  }));
}

export async function getNativeRefFiles(
  path: string,
  gitRef: string
): Promise<Record<string, string>> {
  return invokeTauri<Record<string, string>>('get_native_ref_files', {
    path,
    gitRef,
  });
}

export async function getNativeFileHistory(
  path: string,
  filePath: string
): Promise<NativeFileHistoryEntry[]> {
  return invokeTauri<NativeFileHistoryEntry[]>('get_native_file_history', {
    path,
    filePath,
  });
}

function makeNativeAuthor(name: string, email: string, idx: number): GitAuthor {
  const cleanName = name.trim() || 'Developer';
  const parts = cleanName.split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : cleanName.slice(0, 2).toUpperCase();
  return {
    name: cleanName,
    email: email.trim(),
    initials,
    color: LANE_COLORS[idx % LANE_COLORS.length],
  };
}

export function nativeRepoIdFromPath(localPath: string): string {
  const normalized = localPath.replace(/\\/g, '/').replace(/\/+$/, '');
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return `native-${hash.toString(16)}`;
}

/**
 * Converts a live Rust git2 NativeRepoSnapshot into Gitdrasil's interactive RepoState.
 */
export function hydrateNativeRepo(
  snap: NativeRepoSnapshot,
  existingRepo?: RepoState | null,
  globalIdentity?: { name?: string; email?: string }
): RepoState {
  const commits: Record<string, GitCommit> = {};
  const knownIds = new Set(snap.commits.map((c) => c.id));
  const headId = snap.headCommitId || snap.commits[0]?.id || '';

  const sharedHeadFiles = snap.headFiles;

  snap.commits.forEach((c, idx) => {
    const existingFiles = existingRepo?.commits[c.id]?.files;
    commits[c.id] = {
      id: c.id,
      shortId: c.shortId,
      summary: c.summary,
      body: c.body,
      author: makeNativeAuthor(c.authorName, c.authorEmail, idx),
      timestamp: c.timestamp,
      parents: c.parents.filter((p) => knownIds.has(p)),
      files: c.id === headId ? sharedHeadFiles : existingFiles ?? sharedHeadFiles,
    };
  });

  // Ensure brand-new `git init` repos with 0 commits still render cleanly
  if (Object.keys(commits).length === 0) {
    const emptyId = '0000000000000000000000000000000000000000';
    commits[emptyId] = {
      id: emptyId,
      shortId: 'unborn',
      summary: 'Empty repository (no commits yet)',
      body: 'Stage and commit your first files to create the initial commit.',
      author: makeNativeAuthor(
        globalIdentity?.name || 'Local User',
        globalIdentity?.email || '',
        0
      ),
      timestamp: Date.now(),
      parents: [],
      files: {},
    };
  }

  const branches: Record<string, GitBranch> = {};
  const remoteBranches: Record<string, GitRemoteBranch> = {};
  let localIdx = 0;

  for (const b of snap.branches) {
    if (!commits[b.commitId]) continue;
    if (b.isRemote) {
      const remoteName = b.remote || 'origin';
      const fullName = `${remoteName}/${b.name}`;
      remoteBranches[fullName] = {
        remote: remoteName,
        name: b.name,
        fullName,
        commitId: b.commitId,
      };
    } else {
      branches[b.name] = {
        name: b.name,
        commitId: b.commitId,
        upstream: b.upstream || undefined,
        color: LANE_COLORS[localIdx % LANE_COLORS.length],
      };
      localIdx += 1;
    }
  }

  const fallbackHeadId = headId && commits[headId] ? headId : Object.keys(commits)[0];
  if (snap.currentBranch && !branches[snap.currentBranch]) {
    branches[snap.currentBranch] = {
      name: snap.currentBranch,
      commitId: fallbackHeadId,
      color: LANE_COLORS[0],
    };
  }

  const tags: Record<string, GitTag> = {};
  for (const t of snap.tags) {
    if (commits[t.commitId]) {
      tags[t.name] = {
        name: t.name,
        commitId: t.commitId,
        message: t.message || undefined,
        createdAt: t.createdAt,
      };
    }
  }

  const stashes: GitStash[] = snap.stashes.map((s) => ({
    id: `stash@{${s.index}}`,
    index: s.index,
    message: s.message,
    branchName: snap.currentBranch || snap.defaultBranch,
    baseCommitId: s.commitId,
    timestamp: s.timestamp || Date.now(),
    workingFiles: {},
    stagedFiles: {},
  }));

  const head: RepoState['head'] = snap.currentBranch
    ? { type: 'branch', ref: snap.currentBranch }
    : { type: 'detached', commitId: fallbackHeadId };

  // Reconstruct stagingIndex and workingTree from delta overrides (falling back to full maps if present)
  const stagingIndex: Record<string, string> = snap.indexFiles
    ? { ...snap.indexFiles }
    : { ...sharedHeadFiles };
  if (snap.indexOverrides) {
    for (const [p, content] of Object.entries(snap.indexOverrides)) {
      if (content === null) {
        delete stagingIndex[p];
      } else {
        stagingIndex[p] = content;
      }
    }
  }

  const workingTree: Record<string, string> = snap.workingFiles
    ? { ...snap.workingFiles }
    : { ...stagingIndex };
  if (snap.workingOverrides) {
    for (const [p, content] of Object.entries(snap.workingOverrides)) {
      if (content === null) {
        delete workingTree[p];
      } else {
        workingTree[p] = content;
      }
    }
  }

  return {
    id: existingRepo?.id || nativeRepoIdFromPath(snap.path),
    name: snap.name,
    description: `Local Disk · ${snap.path}`,
    remoteUrl: snap.remoteUrl || snap.path,
    defaultBranch: snap.defaultBranch || 'main',
    sourceMode: 'native',
    localPath: snap.path,
    currentUser: makeNativeAuthor(
      globalIdentity?.name || existingRepo?.currentUser.name || 'Local User',
      globalIdentity?.email || existingRepo?.currentUser.email || '',
      0
    ),
    commits,
    branches,
    remoteBranches,
    tags,
    stashes,
    pullRequests: existingRepo?.pullRequests ?? [],
    head,
    workingTree,
    stagingIndex,
    mergeState: null,
    pendingRemoteCommits: [],
    pendingRemoteRefs: {},
    undoStack: [],
    redoStack: [],
  };
}

/**
 * Splits a user-typed terminal command string into argv tokens respecting quotes.
 */
export function tokenizeShellArgs(raw: string): string[] {
  const args: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        args.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) args.push(cur);
  return args;
}

const NATIVE_PATHS_KEY = 'gitdrasil.nativeRepoPaths.v1';
const ACTIVE_TAB_KEY = 'gitdrasil.activeTabId.v1';

export function loadSavedNativeRepoPaths(): string[] {
  try {
    const raw = window.localStorage.getItem(NATIVE_PATHS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

export function saveOpenNativeRepoPaths(paths: string[]): void {
  try {
    window.localStorage.setItem(NATIVE_PATHS_KEY, JSON.stringify(Array.from(new Set(paths))));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSavedActiveTabId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_TAB_KEY);
  } catch {
    return null;
  }
}

export function saveActiveTabId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_TAB_KEY, id);
  } catch {
    // ignore
  }
}

export interface RecentLocalRepo {
  name: string;
  path: string;
  lastOpenedAt: number;
}

const RECENT_REPOS_KEY = 'gitdrasil.recentLocalRepos.v1';

export function loadRecentLocalRepos(): RecentLocalRepo[] {
  try {
    const raw = window.localStorage.getItem(RECENT_REPOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is RecentLocalRepo =>
          Boolean(r) && typeof r.name === 'string' && typeof r.path === 'string'
      )
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function recordRecentLocalRepo(name: string, path: string): RecentLocalRepo[] {
  const existing = loadRecentLocalRepos().filter((r) => r.path !== path);
  const next: RecentLocalRepo[] = [{ name, path, lastOpenedAt: Date.now() }, ...existing].slice(
    0,
    30
  );
  try {
    window.localStorage.setItem(RECENT_REPOS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function removeRecentLocalRepo(path: string): RecentLocalRepo[] {
  const next = loadRecentLocalRepos().filter((r) => r.path !== path);
  try {
    window.localStorage.setItem(RECENT_REPOS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

