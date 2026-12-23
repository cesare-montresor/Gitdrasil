import { generateSha } from './engine';
import { GitAuthor, GitCommit, RepoState } from './types';

const AUTHORS: Record<string, GitAuthor> = {
  elena: { name: 'Elena Rostova', email: 'elena@gitdrasil.dev', initials: 'ER', color: '#14B8A6' },
  marcus: { name: 'Marcus Chen', email: 'marcus@gitdrasil.dev', initials: 'MC', color: '#38BDF8' },
  priya: { name: 'Priya Nair', email: 'priya@gitdrasil.dev', initials: 'PN', color: '#F59E0B' },
  tomas: { name: 'Tomas Lindqvist', email: 'tomas@gitdrasil.dev', initials: 'TL', color: '#A78BFA' },
};

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function makeCommit(
  seed: string,
  summary: string,
  body: string,
  author: GitAuthor,
  timestamp: number,
  parents: string[],
  files: Record<string, string>
): GitCommit {
  const id = generateSha(seed);
  return {
    id,
    shortId: id.slice(0, 7),
    summary,
    body,
    author,
    timestamp,
    parents,
    files: { ...files },
  };
}

export function createGitdrasilCoreRepo(): RepoState {
  const now = Date.now();

  // Commit 1: Initial scaffold
  const f1: Record<string, string> = {
    'README.md': `# gitdrasil-core\n\nHigh-throughput Rust/TypeScript Git object parser and packfile index engine.\n\n## Architecture\n- Zero-copy packfile reader\n- Parallel DAG topological sorter\n- Streaming Myers diff engine\n`,
    'src/packfile.ts': `export interface PackHeader {\n  signature: string;\n  version: number;\n  objectCount: number;\n}\n\nexport function parsePackHeader(buf: Uint8Array): PackHeader {\n  const signature = new TextDecoder().decode(buf.slice(0, 4));\n  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);\n  return {\n    signature,\n    version: view.getUint32(4, false),\n    objectCount: view.getUint32(8, false),\n  };\n}\n`,
    'src/scheduler.ts': `export interface WorkerConfig {\n  maxConcurrency: number;\n  chunkBytes: number;\n  timeoutMs: number;\n}\n\nexport const DEFAULT_CONFIG: WorkerConfig = {\n  maxConcurrency: 4,\n  chunkBytes: 65536,\n  timeoutMs: 5000,\n};\n\nexport function createScheduler(config: Partial<WorkerConfig> = {}) {\n  const merged = { ...DEFAULT_CONFIG, ...config };\n  return {\n    config: merged,\n    describe: () => \`Pool(\${merged.maxConcurrency} workers, \${merged.chunkBytes}B chunks)\`,\n  };\n}\n`,
    'src/diffEngine.ts': `export type DiffMode = 'unified' | 'split';\n\nexport function computeLineStats(before: string, after: string) {\n  const a = before.split('\\n');\n  const b = after.split('\\n');\n  return {\n    beforeLines: a.length,\n    afterLines: b.length,\n    delta: b.length - a.length,\n  };\n}\n`,
    'package.json': `{\n  "name": "gitdrasil-core",\n  "version": "1.3.0",\n  "license": "MIT",\n  "type": "module"\n}\n`,
  };
  const c1 = makeCommit('keel-c1', 'Initial repository scaffold and packfile header reader', 'Sets up core TypeScript modules and MIT license manifest.', AUTHORS.elena, now - 11 * DAY, [], f1);

  // Commit 2: Add LRU cache on main
  const f2: Record<string, string> = {
    ...f1,
    'src/cache.ts': `export class ObjectCache<T> {\n  private store = new Map<string, T>();\n  constructor(private readonly maxEntries = 2048) {}\n\n  get(sha: string): T | undefined {\n    const item = this.store.get(sha);\n    if (item !== undefined) {\n      this.store.delete(sha);\n      this.store.set(sha, item);\n    }\n    return item;\n  }\n\n  set(sha: string, value: T): void {\n    if (this.store.size >= this.maxEntries) {\n      const oldest = this.store.keys().next().value;\n      if (oldest) this.store.delete(oldest);\n    }\n    this.store.set(sha, value);\n  }\n}\n`,
  };
  const c2 = makeCommit('keel-c2', 'Add bounded LRU object cache for decoded commits', 'Prevents memory spikes on monorepos exceeding 100k commits.', AUTHORS.marcus, now - 9 * DAY, [c1.id], f2);

  // Branch A: feature/streaming-diff from c2
  const f3: Record<string, string> = {
    ...f2,
    'src/diffEngine.ts': `export type DiffMode = 'unified' | 'split';\n\nexport interface HunkSummary {\n  oldStart: number;\n  newStart: number;\n  added: number;\n  removed: number;\n}\n\nexport function computeLineStats(before: string, after: string) {\n  const a = before.split('\\n');\n  const b = after.split('\\n');\n  let unchanged = 0;\n  const minLen = Math.min(a.length, b.length);\n  for (let i = 0; i < minLen; i++) {\n    if (a[i] === b[i]) unchanged++;\n  }\n  return {\n    beforeLines: a.length,\n    afterLines: b.length,\n    unchanged,\n    delta: b.length - a.length,\n  };\n}\n`,
  };
  const c3 = makeCommit('keel-c3', 'Implement hunk summary metrics in diff engine', 'Adds prefix/line parity counters for fast file list previews.', AUTHORS.priya, now - 7 * DAY, [c2.id], f3);

  const f4: Record<string, string> = {
    ...f3,
    'src/diffEngine.ts': `${f3['src/diffEngine.ts']}\nexport function formatDiffHeader(path: string, mode: DiffMode): string {\n  return \`diff --git a/\${path} b/\${path} [\${mode}]\`;\n}\n`,
  };
  const c4 = makeCommit('keel-c4', 'Add unified/split header formatter for patch exports', 'Ensures generated patches remain compatible with git apply.', AUTHORS.priya, now - 6 * DAY, [c3.id], f4);

  // Main continues concurrently from c2: c5
  const f5: Record<string, string> = {
    ...f2,
    'src/packfile.ts': `export interface PackHeader {\n  signature: string;\n  version: number;\n  objectCount: number;\n  checksumValid: boolean;\n}\n\nexport function parsePackHeader(buf: Uint8Array): PackHeader {\n  if (buf.byteLength < 12) {\n    throw new Error('Truncated packfile header');\n  }\n  const signature = new TextDecoder().decode(buf.slice(0, 4));\n  if (signature !== 'PACK') {\n    throw new Error(\`Invalid pack signature: \${signature}\`);\n  }\n  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);\n  return {\n    signature,\n    version: view.getUint32(4, false),\n    objectCount: view.getUint32(8, false),\n    checksumValid: buf.byteLength >= 32,\n  };\n}\n`,
  };
  const c5 = makeCommit('keel-c5', 'Validate PACK signature and guard truncated buffers', 'Fixes out-of-bounds DataView reads on corrupted pack streams.', AUTHORS.elena, now - 6 * DAY + 4 * HOUR, [c2.id], f5);

  // Merge feature/streaming-diff (c4) into main (c5) -> c6
  const f6: Record<string, string> = {
    ...f5,
    'src/diffEngine.ts': f4['src/diffEngine.ts'],
  };
  const c6 = makeCommit('keel-c6', "Merge branch 'feature/streaming-diff' into main", 'Brings streaming hunk summary metrics and patch headers into main.', AUTHORS.elena, now - 5 * DAY, [c5.id, c4.id], f6);

  // Hotfix branch off c6
  const f7: Record<string, string> = {
    ...f6,
    'src/cache.ts': f6['src/cache.ts'].replace('maxEntries = 2048', 'maxEntries = 4096'),
    'package.json': `{\n  "name": "gitdrasil-core",\n  "version": "1.3.1",\n  "license": "MIT",\n  "type": "module"\n}\n`,
  };
  const c7 = makeCommit('keel-c7', 'Bump LRU default capacity to 4096 and release v1.3.1', 'Reduces cache thrashing when scrolling 20k+ commit histories.', AUTHORS.tomas, now - 4 * DAY, [c6.id], f7);

  // Main merges hotfix -> c8 (v1.4.0-rc1 base)
  const f8: Record<string, string> = {
    ...f7,
    'src/scheduler.ts': `export interface WorkerConfig {\n  maxConcurrency: number;\n  chunkBytes: number;\n  timeoutMs: number;\n  retryLimit: number;\n}\n\nexport const DEFAULT_CONFIG: WorkerConfig = {\n  maxConcurrency: 8,\n  chunkBytes: 131072,\n  timeoutMs: 8000,\n  retryLimit: 2,\n};\n\nexport function createScheduler(config: Partial<WorkerConfig> = {}) {\n  const merged = { ...DEFAULT_CONFIG, ...config };\n  return {\n    config: merged,\n    describe: () => \`Pool(\${merged.maxConcurrency} workers, \${merged.chunkBytes}B chunks, retries=\${merged.retryLimit})\`,\n  };\n}\n`,
  };
  const c8 = makeCommit('keel-c8', 'Tune worker scheduler to 8 threads and 128KB chunks', 'Doubles parallel rev-walk throughput on multi-core laptops.', AUTHORS.elena, now - 3 * DAY, [c7.id], f8);

  // Branch B (CLEAN MERGE / PR #42): feat/graph-lanes off c8
  const f9: Record<string, string> = {
    ...f8,
    'src/graphLanes.ts': `export interface LaneAssignment {\n  commitSha: string;\n  lane: number;\n  colorToken: string;\n}\n\nexport function assignCommitLane(existing: number[], preferred: number): number {\n  if (!existing.includes(preferred)) return preferred;\n  let lane = 0;\n  while (existing.includes(lane)) lane++;\n  return lane;\n}\n`,
  };
  const c9 = makeCommit('keel-c9', 'Add deterministic lane allocator for commit graph', 'Minimizes edge crossings when rendering octopus merges.', AUTHORS.marcus, now - 2 * DAY, [c8.id], f9);

  const f10: Record<string, string> = {
    ...f9,
    'src/graphLanes.ts': `${f9['src/graphLanes.ts']}\nexport function computeBezierPath(x1: number, y1: number, x2: number, y2: number): string {\n  const midY = (y1 + y2) / 2;\n  return \`M \${x1} \${y1} C \${x1} \${midY}, \${x2} \${midY}, \${x2} \${y2}\`;\n}\n`,
  };
  const c10 = makeCommit('keel-c10', 'Add cubic Bezier connector generator for branch forks', 'Produces smooth S-curves between adjacent lanes.', AUTHORS.marcus, now - 1 * DAY - 6 * HOUR, [c9.id], f10);

  // Branch C (REAL MERGE CONFLICT READY TO DEMO!): fix/scheduler-backoff off c7 (conflicts with c8 on src/scheduler.ts!)
  const f11: Record<string, string> = {
    ...f7,
    'src/scheduler.ts': `export interface WorkerConfig {\n  maxConcurrency: number;\n  chunkBytes: number;\n  timeoutMs: number;\n  backoffFactor: number;\n}\n\nexport const DEFAULT_CONFIG: WorkerConfig = {\n  maxConcurrency: 6,\n  chunkBytes: 65536,\n  timeoutMs: 12000,\n  backoffFactor: 1.5,\n};\n\nexport function createScheduler(config: Partial<WorkerConfig> = {}) {\n  const merged = { ...DEFAULT_CONFIG, ...config };\n  return {\n    config: merged,\n    describe: () => \`Pool(\${merged.maxConcurrency} workers, backoff=\${merged.backoffFactor}x)\`,\n  };\n}\n`,
  };
  const c11 = makeCommit('keel-c11', 'Add exponential backoff config to worker scheduler', 'Prevents I/O saturation on slow network mounts. (Merging into main triggers a real 3-way conflict on src/scheduler.ts!)', AUTHORS.priya, now - 1 * DAY - 2 * HOUR, [c7.id], f11);

  // Local commit ahead on main (c12) so user can Push!
  const f12: Record<string, string> = {
    ...f8,
    'README.md': `${f8['README.md']}\n## Performance\n- 100k commit rev-walk under 140ms\n- Bounded LRU cache (4096 entries default)\n`,
  };
  const c12 = makeCommit('keel-c12', 'Document rev-walk latency benchmarks in README', 'Records cold and warm benchmark numbers for v1.4 release notes.', AUTHORS.elena, now - 8 * HOUR, [c8.id], f12);

  // Pending unfetched commit on origin/feat/graph-lanes (so Fetch / Pull brings in a live remote commit!)
  const fRemote1: Record<string, string> = {
    ...f10,
    'src/graphLanes.ts': `${f10['src/graphLanes.ts']}\nexport const MAX_VISIBLE_LANES = 12;\n`,
  };
  const cRemote1 = makeCommit('keel-remote-1', 'Cap maximum simultaneous visible graph lanes to 12', 'Protects viewport column width on repositories with dozens of stale branches.', AUTHORS.tomas, now - 2 * HOUR, [c10.id], fRemote1);

  // Working tree has realistic WIP edits (1 staged, 1 unstaged) so the WIP node & diff inspector shine immediately!
  const stagedTree: Record<string, string> = {
    ...f12,
    'package.json': `{\n  "name": "gitdrasil-core",\n  "version": "1.4.0",\n  "license": "MIT",\n  "type": "module"\n}\n`,
  };
  const workingTree: Record<string, string> = {
    ...stagedTree,
    'src/packfile.ts': `${f12['src/packfile.ts']}\nexport function isPackfilePath(filePath: string): boolean {\n  return filePath.endsWith('.pack') || filePath.endsWith('.idx');\n}\n`,
  };

  // Pre-seed a realistic stash
  const stashWorking: Record<string, string> = {
    ...f12,
    'src/cache.ts': `${f12['src/cache.ts']}\n// Experimental telemetry hook for hit-rate sampling\nexport const CACHE_VERSION = 2;\n`,
  };

  const commits: Record<string, GitCommit> = {
    [c1.id]: c1,
    [c2.id]: c2,
    [c3.id]: c3,
    [c4.id]: c4,
    [c5.id]: c5,
    [c6.id]: c6,
    [c7.id]: c7,
    [c8.id]: c8,
    [c9.id]: c9,
    [c10.id]: c10,
    [c11.id]: c11,
    [c12.id]: c12,
  };

  return {
    id: 'repo-gitdrasil-core',
    name: 'gitdrasil-core',
    description: 'High-throughput Git object parser & DAG engine',
    remoteUrl: 'https://github.com/gitdrasil/gitdrasil-core.git',
    defaultBranch: 'main',
    currentUser: AUTHORS.elena,
    commits,
    branches: {
      main: { name: 'main', commitId: c12.id, upstream: 'origin/main', color: '#14B8A6' },
      'feat/graph-lanes': {
        name: 'feat/graph-lanes',
        commitId: c10.id,
        upstream: 'origin/feat/graph-lanes',
        color: '#38BDF8',
      },
      'fix/scheduler-backoff': {
        name: 'fix/scheduler-backoff',
        commitId: c11.id,
        upstream: 'origin/fix/scheduler-backoff',
        color: '#F43F5E',
      },
      'release/1.3': {
        name: 'release/1.3',
        commitId: c7.id,
        upstream: 'origin/release/1.3',
        color: '#F59E0B',
      },
    },
    remoteBranches: {
      'origin/main': { remote: 'origin', name: 'main', fullName: 'origin/main', commitId: c8.id },
      'origin/feat/graph-lanes': {
        remote: 'origin',
        name: 'feat/graph-lanes',
        fullName: 'origin/feat/graph-lanes',
        commitId: c10.id,
      },
      'origin/fix/scheduler-backoff': {
        remote: 'origin',
        name: 'fix/scheduler-backoff',
        fullName: 'origin/fix/scheduler-backoff',
        commitId: c11.id,
      },
      'origin/release/1.3': {
        remote: 'origin',
        name: 'release/1.3',
        fullName: 'origin/release/1.3',
        commitId: c7.id,
      },
      'upstream/main': {
        remote: 'upstream',
        name: 'main',
        fullName: 'upstream/main',
        commitId: c8.id,
      },
      'upstream/release/1.3': {
        remote: 'upstream',
        name: 'release/1.3',
        fullName: 'upstream/release/1.3',
        commitId: c7.id,
      },
    },
    tags: {
      'v1.3.0': { name: 'v1.3.0', commitId: c6.id, message: 'Streaming diff engine release', createdAt: now - 5 * DAY },
      'v1.3.1': { name: 'v1.3.1', commitId: c7.id, message: 'LRU cache hotfix', createdAt: now - 4 * DAY },
    },
    stashes: [
      {
        id: 'stash-seed-1',
        index: 0,
        message: 'WIP on main: cache hit-rate sampling experiment',
        branchName: 'main',
        baseCommitId: c12.id,
        timestamp: now - 3 * HOUR,
        workingFiles: stashWorking,
        stagedFiles: f12,
      },
    ],
    pullRequests: [
      {
        id: 42,
        title: 'Add multi-lane Bezier commit graph allocator',
        description: 'Introduces deterministic lane reuse and cubic Bezier fork paths with zero edge jitter.',
        sourceBranch: 'feat/graph-lanes',
        targetBranch: 'main',
        author: AUTHORS.marcus,
        status: 'open',
        createdAt: now - 1 * DAY,
        checksPassed: true,
      },
      {
        id: 43,
        title: 'Add exponential backoff to worker scheduler',
        description: 'Adds configurable backoff factor for slow network filesystems. Note: touches src/scheduler.ts (conflicts with main).',
        sourceBranch: 'fix/scheduler-backoff',
        targetBranch: 'main',
        author: AUTHORS.priya,
        status: 'open',
        createdAt: now - 18 * HOUR,
        checksPassed: true,
      },
    ],
    head: { type: 'branch', ref: 'main' },
    workingTree,
    stagingIndex: stagedTree,
    mergeState: null,
    pendingRemoteCommits: [cRemote1],
    pendingRemoteRefs: {
      'origin/feat/graph-lanes': cRemote1.id,
    },
    undoStack: [],
    redoStack: [],
  };
}

export function createAtlasUiRepo(): RepoState {
  const now = Date.now();
  const f1: Record<string, string> = {
    'README.md': `# atlas-ui\n\nAccessible headless primitives and design tokens for developer workbenches.\n`,
    'src/tokens.css': `:root {\n  --radius-sm: 4px;\n  --radius-md: 6px;\n  --focus-ring: 0 0 0 2px #14b8a6;\n}\n`,
    'src/Menu.tsx': `export interface MenuItem {\n  id: string;\n  label: string;\n  shortcut?: string;\n}\n\nexport function filterMenuItems(items: MenuItem[], query: string) {\n  const q = query.trim().toLowerCase();\n  return items.filter((item) => item.label.toLowerCase().includes(q));\n}\n`,
  };
  const c1 = makeCommit('atlas-c1', 'Initialize design token tokens.css and Menu primitive', '', AUTHORS.marcus, now - 6 * DAY, [], f1);

  const f2: Record<string, string> = {
    ...f1,
    'src/Shortcut.ts': `export function formatShortcut(keys: string[], isMac: boolean): string {\n  return keys\n    .map((k) => (k === 'Mod' ? (isMac ? '⌘' : 'Ctrl') : k))\n    .join(isMac ? '' : '+');\n}\n`,
  };
  const c2 = makeCommit('atlas-c2', 'Add cross-platform keyboard shortcut formatter', 'Normalizes Mod key to Command on macOS and Ctrl on Linux/Windows.', AUTHORS.tomas, now - 4 * DAY, [c1.id], f2);

  const f3: Record<string, string> = {
    ...f2,
    'src/tokens.css': `:root {\n  --radius-sm: 4px;\n  --radius-md: 6px;\n  --radius-lg: 8px;\n  --focus-ring: 0 0 0 2px #14b8a6;\n  --panel-border: #262d3d;\n}\n`,
  };
  const c3 = makeCommit('atlas-c3', 'Add hairline panel border and large radius tokens', '', AUTHORS.elena, now - 2 * DAY, [c2.id], f3);

  const f4: Record<string, string> = {
    ...f2,
    'src/Menu.tsx': `${f2['src/Menu.tsx']}\nexport function nextActiveIndex(current: number, delta: number, total: number): number {\n  if (total <= 0) return -1;\n  return (current + delta + total) % total;\n}\n`,
  };
  const c4 = makeCommit('atlas-c4', 'Support cyclic arrow-key navigation in Menu', 'Wraps focus cleanly from last item back to first.', AUTHORS.priya, now - 1 * DAY, [c2.id], f4);

  return {
    id: 'repo-atlas-ui',
    name: 'atlas-ui',
    description: 'Headless keyboard-first primitives for desktop web apps',
    remoteUrl: 'https://github.com/gitdrasil/atlas-ui.git',
    defaultBranch: 'main',
    currentUser: AUTHORS.elena,
    commits: {
      [c1.id]: c1,
      [c2.id]: c2,
      [c3.id]: c3,
      [c4.id]: c4,
    },
    branches: {
      main: { name: 'main', commitId: c3.id, upstream: 'origin/main', color: '#14B8A6' },
      'feat/menu-keyboard': {
        name: 'feat/menu-keyboard',
        commitId: c4.id,
        upstream: 'origin/feat/menu-keyboard',
        color: '#A78BFA',
      },
    },
    remoteBranches: {
      'origin/main': { remote: 'origin', name: 'main', fullName: 'origin/main', commitId: c3.id },
      'origin/feat/menu-keyboard': {
        remote: 'origin',
        name: 'feat/menu-keyboard',
        fullName: 'origin/feat/menu-keyboard',
        commitId: c4.id,
      },
    },
    tags: {
      'v0.4.0': { name: 'v0.4.0', commitId: c3.id, message: 'Initial token release', createdAt: now - 2 * DAY },
    },
    stashes: [],
    pullRequests: [
      {
        id: 11,
        title: 'Cyclic arrow-key navigation for Menu',
        description: 'Adds index wrap-around helper for command palettes and context menus.',
        sourceBranch: 'feat/menu-keyboard',
        targetBranch: 'main',
        author: AUTHORS.priya,
        status: 'open',
        createdAt: now - 20 * HOUR,
        checksPassed: true,
      },
    ],
    head: { type: 'branch', ref: 'main' },
    workingTree: { ...f3 },
    stagingIndex: { ...f3 },
    mergeState: null,
    pendingRemoteCommits: [],
    pendingRemoteRefs: {},
    undoStack: [],
    redoStack: [],
  };
}

export function createBlankRepo(name: string, files?: Record<string, string>): RepoState {
  const cleanName = name.trim().replace(/\s+/g, '-') || 'new-repository';
  const now = Date.now();
  const initialFiles: Record<string, string> =
    files && Object.keys(files).length > 0
      ? files
      : {
          'README.md': `# ${cleanName}\n\nInitialized with Gitdrasil Open-Source Git Client.\n`,
          '.gitignore': `node_modules/\ndist/\n.env\n`,
        };
  const c1 = makeCommit(
    `init-${cleanName}-${now}`,
    'Initial commit',
    files && Object.keys(files).length > 0
      ? `Imported ${Object.keys(files).length} file(s) from local folder.`
      : 'Created repository scaffold.',
    AUTHORS.elena,
    now,
    [],
    initialFiles
  );

  return {
    id: `repo-${cleanName}-${now}`,
    name: cleanName,
    description: 'Local Git repository',
    remoteUrl: `https://github.com/local/${cleanName}.git`,
    defaultBranch: 'main',
    currentUser: AUTHORS.elena,
    commits: { [c1.id]: c1 },
    branches: {
      main: { name: 'main', commitId: c1.id, color: '#14B8A6' },
    },
    remoteBranches: {},
    tags: {},
    stashes: [],
    pullRequests: [],
    head: { type: 'branch', ref: 'main' },
    workingTree: { ...initialFiles },
    stagingIndex: { ...initialFiles },
    mergeState: null,
    pendingRemoteCommits: [],
    pendingRemoteRefs: {},
    undoStack: [],
    redoStack: [],
  };
}

const STORAGE_KEY = 'gitdrasil_git_workbench_v1';

export function loadPersistedRepos(): RepoState[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RepoState[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to seeded repos
  }
  return [createGitdrasilCoreRepo(), createAtlasUiRepo()];
}

export function savePersistedRepos(repos: RepoState[]): void {
  try {
    // Limit undoStack serialized depth slightly to stay well within localStorage quota
    const compact = repos.map((r) => ({
      ...r,
      undoStack: r.undoStack.slice(-10),
      redoStack: r.redoStack.slice(-5),
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
