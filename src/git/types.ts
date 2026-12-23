export type FileStatus = 'added' | 'modified' | 'deleted';

export interface GitAuthor {
  name: string;
  email: string;
  initials: string;
  color: string;
}

export interface GitCommit {
  id: string; // 40-char hex SHA
  shortId: string; // 7-char SHA
  summary: string;
  body: string;
  author: GitAuthor;
  timestamp: number; // unix ms
  parents: string[]; // 0 = root, 1 = normal, 2 = merge
  files: Record<string, string>; // full tree snapshot
}

export interface GitBranch {
  name: string;
  commitId: string;
  upstream?: string; // e.g. 'origin/main'
  color?: string;
}

export interface GitRemoteBranch {
  remote: string; // e.g. 'origin'
  name: string; // e.g. 'main'
  fullName: string; // e.g. 'origin/main'
  commitId: string;
}

export interface GitTag {
  name: string;
  commitId: string;
  message?: string;
  createdAt: number;
}

export interface GitStash {
  id: string;
  index: number;
  message: string;
  branchName: string;
  baseCommitId: string;
  timestamp: number;
  workingFiles: Record<string, string>;
  stagedFiles: Record<string, string>;
}

export interface GitPullRequest {
  id: number;
  title: string;
  description: string;
  sourceBranch: string;
  targetBranch: string;
  author: GitAuthor;
  status: 'open' | 'merged' | 'closed';
  createdAt: number;
  checksPassed: boolean;
}

export interface ConflictBlock {
  id: string;
  type: 'common' | 'conflict';
  lines: string[]; // used when type === 'common'
  baseLines?: string[];
  oursLines?: string[];
  theirsLines?: string[];
  choice?: 'ours' | 'theirs' | 'both' | 'none';
}

export interface MergeConflictFile {
  path: string;
  baseContent: string;
  oursContent: string;
  theirsContent: string;
  blocks: ConflictBlock[];
  resolvedContent: string;
  resolved: boolean;
}

export interface MergeState {
  inProgress: boolean;
  mode: 'merge' | 'rebase' | 'cherry-pick';
  sourceBranch: string;
  sourceCommitId: string;
  targetBranch: string;
  conflicts: Record<string, MergeConflictFile>;
}

export interface RepoSnapshot {
  commits: Record<string, GitCommit>;
  branches: Record<string, GitBranch>;
  remoteBranches: Record<string, GitRemoteBranch>;
  tags: Record<string, GitTag>;
  stashes: GitStash[];
  pullRequests: GitPullRequest[];
  head: { type: 'branch'; ref: string } | { type: 'detached'; commitId: string };
  workingTree: Record<string, string>;
  stagingIndex: Record<string, string>;
  mergeState: MergeState | null;
}

export interface RepoState extends RepoSnapshot {
  id: string;
  name: string;
  description: string;
  remoteUrl: string;
  defaultBranch: string;
  /** 'native' when backed by a real local Git repo via Tauri desktop; 'sandbox' in web/demo */
  sourceMode?: 'sandbox' | 'native';
  /** Absolute filesystem path when sourceMode === 'native' */
  localPath?: string;
  currentUser: GitAuthor;
  /** Unfetched commits sitting on the simulated remote to demonstrate real Fetch / Pull */
  pendingRemoteCommits: GitCommit[];
  pendingRemoteRefs: Record<string, string>; // fullName -> commitId
  undoStack: { label: string; snapshot: RepoSnapshot }[];
  redoStack: { label: string; snapshot: RepoSnapshot }[];
}

export interface FileChange {
  path: string;
  status: FileStatus;
  oldContent: string;
  newContent: string;
  additions: number;
  deletions: number;
}

export interface DiffLine {
  type: 'context' | 'add' | 'delete';
  content: string;
  oldLineNo: number | null;
  newLineNo: number | null;
}

export interface DiffHunk {
  id: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  status: FileStatus;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  oldContent: string;
  newContent: string;
}

export interface GraphConnector {
  fromLane: number;
  toLane: number;
  color: string;
  dashed?: boolean;
}

export interface GraphRow {
  type: 'wip' | 'commit';
  id: string;
  commit?: GitCommit;
  lane: number;
  color: string;
  /** Active lane indices passing straight through this row */
  passingLanes: { lane: number; color: string }[];
  /** Lines going UP from this row to previous row */
  incomingLines: GraphConnector[];
  /** Lines going DOWN from this row to next row */
  outgoingLines: GraphConnector[];
  localBranches: string[];
  remoteBranches: string[];
  tags: string[];
  isHead: boolean;
  isMergeCommit: boolean;
  stashCount?: number;
}

export interface TerminalEntry {
  id: string;
  command: string;
  output: string;
  isError?: boolean;
  timestamp: number;
}
