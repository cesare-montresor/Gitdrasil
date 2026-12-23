import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as path from 'node:path';

const execFileAsync = promisify(execFile);

export interface FileCommitEntry {
  sha: string;
  shortSha: string;
  parentSha: string | null;
  author: string;
  email: string;
  timestamp: number;
  subject: string;
  body: string;
  additions: number;
  deletions: number;
  filePathAtCommit: string;
  status: 'A' | 'M' | 'D' | 'R';
}

export interface FileContributorSummary {
  author: string;
  email: string;
  commits: number;
  additions: number;
  deletions: number;
  sharePct: number;
}

export interface SingleFileHistorySummary {
  repoRoot: string;
  relativePath: string;
  totalCommits: number;
  totalAdditions: number;
  totalDeletions: number;
  firstCommitAt: number | null;
  lastCommitAt: number | null;
  primaryAuthor: string | null;
  contributors: FileContributorSummary[];
  entries: FileCommitEntry[];
}

export interface BranchInfo {
  name: string;
  isCurrent: boolean;
  isRemote: boolean;
  remoteName?: string;
  shortName: string;
  sha: string;
  subject: string;
}

export interface GraphCommitInfo {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  timestamp: number;
  subject: string;
  refs: string[];
}

export interface RepoOverviewData {
  repoRoot: string;
  currentBranch: string;
  localBranches: BranchInfo[];
  remotesByOrigin: Record<string, BranchInfo[]>;
  recentCommits: GraphCommitInfo[];
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: 25 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

export async function findRepoRoot(targetPath: string): Promise<string | null> {
  try {
    const dir = targetPath;
    const out = await runGit(dir, ['rev-parse', '--show-toplevel']);
    const trimmed = out.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export async function getSingleFileHistory(
  repoRoot: string,
  absoluteFilePath: string,
  maxCommits = 80
): Promise<SingleFileHistorySummary> {
  const relativePath = path.relative(repoRoot, absoluteFilePath).split(path.sep).join('/');

  const RECORD_SEP = '\x1e';
  const FIELD_SEP = '\x1f';
  const format = `${RECORD_SEP}%H${FIELD_SEP}%h${FIELD_SEP}%P${FIELD_SEP}%an${FIELD_SEP}%ae${FIELD_SEP}%at${FIELD_SEP}%s${FIELD_SEP}%b${FIELD_SEP}`;

  let raw = '';
  try {
    raw = await runGit(repoRoot, [
      'log',
      '--follow',
      `--max-count=${maxCommits}`,
      '--numstat',
      `--pretty=format:${format}`,
      '--',
      relativePath,
    ]);
  } catch {
    raw = '';
  }

  const entries: FileCommitEntry[] = [];
  const blocks = raw.split(RECORD_SEP).filter((b) => b.trim().length > 0);

  for (const block of blocks) {
    const parts = block.split(FIELD_SEP);
    if (parts.length < 9) continue;

    const sha = parts[0].trim();
    const shortSha = parts[1].trim();
    const parentsRaw = parts[2].trim();
    const parentSha = parentsRaw ? parentsRaw.split(/\s+/)[0] : null;
    const author = parts[3].trim() || 'Unknown';
    const email = parts[4].trim();
    const timestamp = Number.parseInt(parts[5].trim(), 10) || 0;
    const subject = parts[6].trim();
    const body = parts[7].trim();
    const numstatSection = parts.slice(8).join(FIELD_SEP).trim();

    let additions = 0;
    let deletions = 0;
    let filePathAtCommit = relativePath;
    let renamed = false;

    for (const line of numstatSection.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const cols = trimmed.split('\t');
      if (cols.length >= 3) {
        const addVal = cols[0] === '-' ? 0 : Number.parseInt(cols[0], 10) || 0;
        const delVal = cols[1] === '-' ? 0 : Number.parseInt(cols[1], 10) || 0;
        additions += addVal;
        deletions += delVal;
        const trackedPath = cols.slice(2).join('\t').trim();
        if (trackedPath.includes('=>')) {
          renamed = true;
          // Normalize git rename syntax like "src/{old.ts => new.ts}" or "old.ts => new.ts"
          const braceMatch = trackedPath.match(/^(.*)\{(.*) => (.*)\}(.*)$/);
          if (braceMatch) {
            filePathAtCommit = `${braceMatch[1]}${braceMatch[3]}${braceMatch[4]}`.replace(/\/+/g, '/');
          } else {
            const arrowParts = trackedPath.split('=>');
            filePathAtCommit = arrowParts[arrowParts.length - 1].trim();
          }
        } else if (trackedPath) {
          filePathAtCommit = trackedPath;
        }
      }
    }

    entries.push({
      sha,
      shortSha,
      parentSha,
      author,
      email,
      timestamp,
      subject,
      body,
      additions,
      deletions,
      filePathAtCommit,
      status: renamed ? 'R' : 'M',
    });
  }

  // Mark the oldest revision as Added ('A') when file started with additions and no deletions
  if (entries.length > 0) {
    const oldest = entries[entries.length - 1];
    if (oldest.deletions === 0 && oldest.additions > 0) {
      oldest.status = 'A';
    }
  }

  let totalAdditions = 0;
  let totalDeletions = 0;
  const contribMap = new Map<string, FileContributorSummary>();

  for (const e of entries) {
    totalAdditions += e.additions;
    totalDeletions += e.deletions;
    const key = e.email || e.author;
    const existing = contribMap.get(key);
    if (existing) {
      existing.commits += 1;
      existing.additions += e.additions;
      existing.deletions += e.deletions;
    } else {
      contribMap.set(key, {
        author: e.author,
        email: e.email,
        commits: 1,
        additions: e.additions,
        deletions: e.deletions,
        sharePct: 0,
      });
    }
  }

  const contributors = Array.from(contribMap.values())
    .sort((a, b) => b.commits - a.commits || b.additions - a.additions)
    .map((c) => ({
      ...c,
      sharePct: entries.length > 0 ? Math.round((c.commits / entries.length) * 100) : 0,
    }));

  return {
    repoRoot,
    relativePath,
    totalCommits: entries.length,
    totalAdditions,
    totalDeletions,
    firstCommitAt: entries.length > 0 ? entries[entries.length - 1].timestamp : null,
    lastCommitAt: entries.length > 0 ? entries[0].timestamp : null,
    primaryAuthor: contributors[0]?.author ?? null,
    contributors,
    entries,
  };
}

export async function getFileContentAtCommit(
  repoRoot: string,
  sha: string,
  relativePath: string
): Promise<string> {
  if (!sha || sha === 'EMPTY') return '';
  try {
    return await runGit(repoRoot, ['show', `${sha}:${relativePath}`]);
  } catch {
    return '';
  }
}

export async function getRepoOverview(repoRoot: string, maxCommits = 60): Promise<RepoOverviewData> {
  let currentBranch = 'HEAD';
  try {
    const headName = (await runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    if (headName) currentBranch = headName;
  } catch {
    // detached or empty repo
  }

  const localBranches: BranchInfo[] = [];
  const remotesByOrigin: Record<string, BranchInfo[]> = {};

  try {
    const refsRaw = await runGit(repoRoot, [
      'for-each-ref',
      '--format=%(refname)\x1f%(refname:short)\x1f%(objectname:short)\x1f%(subject)\x1f%(HEAD)',
      'refs/heads',
      'refs/remotes',
    ]);

    for (const line of refsRaw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [fullRef, shortRef, sha, subject, headMark] = line.split('\x1f');
      if (!fullRef || shortRef.endsWith('/HEAD')) continue;

      if (fullRef.startsWith('refs/heads/')) {
        localBranches.push({
          name: shortRef,
          shortName: shortRef,
          isCurrent: headMark === '*',
          isRemote: false,
          sha: sha || '',
          subject: subject || '',
        });
      } else if (fullRef.startsWith('refs/remotes/')) {
        const slashIdx = shortRef.indexOf('/');
        const remoteName = slashIdx > 0 ? shortRef.slice(0, slashIdx) : 'origin';
        const branchShort = slashIdx > 0 ? shortRef.slice(slashIdx + 1) : shortRef;
        if (!remotesByOrigin[remoteName]) {
          remotesByOrigin[remoteName] = [];
        }
        remotesByOrigin[remoteName].push({
          name: shortRef,
          shortName: branchShort,
          isCurrent: false,
          isRemote: true,
          remoteName,
          sha: sha || '',
          subject: subject || '',
        });
      }
    }
  } catch {
    // ignore empty repo
  }

  const recentCommits: GraphCommitInfo[] = [];
  try {
    const logRaw = await runGit(repoRoot, [
      'log',
      '--all',
      `--max-count=${maxCommits}`,
      '--pretty=format:%H\x1f%h\x1f%P\x1f%an\x1f%at\x1f%D\x1f%s',
    ]);

    for (const line of logRaw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [sha, shortSha, parentsRaw, author, ts, refsRaw, subject] = line.split('\x1f');
      const parents = parentsRaw ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [];
      const refs = refsRaw
        ? refsRaw
            .split(',')
            .map((r) => r.trim())
            .filter(Boolean)
        : [];
      recentCommits.push({
        sha,
        shortSha,
        parents,
        author: author || 'Unknown',
        timestamp: Number.parseInt(ts, 10) || 0,
        subject: subject || '',
        refs,
      });
    }
  } catch {
    // ignore empty repo
  }

  return {
    repoRoot,
    currentBranch,
    localBranches,
    remotesByOrigin,
    recentCommits,
  };
}

export async function checkoutBranch(repoRoot: string, branchName: string): Promise<void> {
  await runGit(repoRoot, ['checkout', branchName]);
}
