import { generateSha } from './engine';
import { GitAuthor, GitCommit, RepoState } from './types';

export const DEFAULT_LOCAL_AUTHOR: GitAuthor = {
  name: 'Git User',
  email: 'user@example.com',
  initials: 'GU',
  color: '#14B8A6',
};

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

export interface CreateBlankRepoOptions {
  files?: Record<string, string>;
  defaultBranch?: string;
  user?: GitAuthor;
}

export function createBlankRepo(
  name: string,
  options?: CreateBlankRepoOptions | Record<string, string>
): RepoState {
  // Support both options object and legacy files record
  const isOptsObj =
    options !== undefined &&
    ('files' in options || 'defaultBranch' in options || 'user' in options);
  const opts: CreateBlankRepoOptions = isOptsObj
    ? (options as CreateBlankRepoOptions)
    : { files: options as Record<string, string> | undefined };

  const cleanName = name.trim().replace(/\s+/g, '-') || 'new-repository';
  const branchName = (opts.defaultBranch || 'main').trim() || 'main';
  const author = opts.user ?? DEFAULT_LOCAL_AUTHOR;
  const now = Date.now();
  const providedFiles = opts.files;
  const initialFiles: Record<string, string> =
    providedFiles && Object.keys(providedFiles).length > 0
      ? providedFiles
      : {
          'README.md': `# ${cleanName}\n\nInitialized with Gitdrasil.\n`,
          '.gitignore': `node_modules/\ndist/\n.env\n`,
        };

  const c1 = makeCommit(
    `init-${cleanName}-${now}`,
    'Initial commit',
    providedFiles && Object.keys(providedFiles).length > 0
      ? `Imported ${Object.keys(providedFiles).length} file(s) from local folder.`
      : 'Created repository scaffold.',
    author,
    now,
    [],
    initialFiles
  );

  return {
    id: `repo-${cleanName}-${now}`,
    name: cleanName,
    description: 'Local workspace repository',
    remoteUrl: `https://github.com/local/${cleanName}.git`,
    defaultBranch: branchName,
    sourceMode: 'sandbox',
    currentUser: author,
    commits: { [c1.id]: c1 },
    branches: {
      [branchName]: { name: branchName, commitId: c1.id, color: '#14B8A6' },
    },
    remoteBranches: {},
    tags: {},
    stashes: [],
    pullRequests: [],
    head: { type: 'branch', ref: branchName },
    workingTree: { ...initialFiles },
    stagingIndex: { ...initialFiles },
    mergeState: null,
    pendingRemoteCommits: [],
    pendingRemoteRefs: {},
    undoStack: [],
    redoStack: [],
  };
}

const STORAGE_KEY = 'gitdrasil_workspaces_v2';

export function loadPersistedRepos(): RepoState[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RepoState[];
      if (Array.isArray(parsed)) {
        return parsed.filter((r) => Boolean(r && r.id && r.name && r.commits));
      }
    }
  } catch {
    // Clean empty workspace on corrupted storage
  }
  return [];
}

export function savePersistedRepos(repos: RepoState[]): void {
  try {
    if (repos.length === 0) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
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
