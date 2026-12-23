import { GitAuthor, GitCommit, RepoState } from '../git/types';
import { LANE_COLORS } from '../git/graphLayout';

export type GitProviderId = 'github' | 'gitlab' | 'bitbucket' | 'custom';
export type AiProviderBackend = 'gemini' | 'openai' | 'anthropic';
export type CommitStyle = 'conventional' | 'concise' | 'detailed';

export interface ProviderStatusInfo {
  id: GitProviderId;
  label: string;
  configured: boolean;
  connected: boolean;
  user: {
    username: string;
    name: string;
    email: string;
    avatarUrl?: string;
  } | null;
  clientIdEnv: string;
  clientSecretEnv: string;
  developerPortalUrl: string;
  baseUrl?: string | null;
  apiFlavor?: string | null;
  supportsSshKeyApi?: boolean;
}

export interface AuthStatusResponse {
  callbackUrl: string;
  providers: ProviderStatusInfo[];
}

export interface RemoteRepoSummary {
  id: string;
  provider: GitProviderId;
  fullName: string;
  name: string;
  owner: string;
  description: string;
  isPrivate: boolean;
  defaultBranch: string;
  cloneUrl: string;
  htmlUrl: string;
  updatedAt: string;
  language?: string;
}

export interface ClonedRepoPayload {
  provider: GitProviderId;
  fullName: string;
  name: string;
  description: string;
  remoteUrl: string;
  defaultBranch: string;
  isPrivate: boolean;
  commits: Array<{
    id: string;
    shortId: string;
    summary: string;
    body: string;
    authorName: string;
    authorEmail: string;
    timestamp: number;
    parents: string[];
  }>;
  branches: Array<{ name: string; commitId: string }>;
  tags: Array<{ name: string; commitId: string }>;
  pullRequests: Array<{
    id: number;
    title: string;
    description: string;
    sourceBranch: string;
    targetBranch: string;
    authorName: string;
    createdAt: number;
  }>;
  headFiles: Record<string, string>;
}

export interface AiBackendStatus {
  id: AiProviderBackend;
  label: string;
  model: string;
  configured: boolean;
  envVar: string;
}

export interface ConflictAdviceResponse {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  recommendation: string;
  hunkAdvice: Array<{
    blockId: string;
    recommendedChoice: 'ours' | 'theirs' | 'both' | 'custom';
    reason: string;
  }>;
  suggestedMergedContent: string;
}

export interface MergeReviewAdviceResponse {
  summary: string;
  riskLevel: 'low' | 'medium' | 'high';
  potentialConflicts: string[];
  checklist: string[];
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiJson<AuthStatusResponse>('/api/auth/status');
}

export async function fetchProviderOAuthUrl(provider: GitProviderId): Promise<{ url: string }> {
  return apiJson<{ url: string }>(`/api/auth/${provider}/url`);
}

export async function disconnectProvider(provider: GitProviderId): Promise<void> {
  await apiJson(`/api/auth/${provider}/logout`, { method: 'POST' });
}

export async function fetchProviderRepos(
  provider: GitProviderId,
  query = ''
): Promise<RemoteRepoSummary[]> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const data = await apiJson<{ repos: RemoteRepoSummary[] }>(
    `/api/providers/${provider}/repos${qs}`
  );
  return data.repos;
}

export async function cloneRemoteRepo(
  provider: GitProviderId,
  repoSpec: string
): Promise<ClonedRepoPayload> {
  const data = await apiJson<{ repository: ClonedRepoPayload }>(
    `/api/providers/${provider}/clone`,
    {
      method: 'POST',
      body: JSON.stringify({ repoSpec }),
    }
  );
  return data.repository;
}

export interface GeneratedSshKeypairResponse {
  algorithm: 'ed25519' | 'rsa';
  comment: string;
  publicKeyOpenSsh: string;
  privateKeyPem: string;
  fingerprintSha256: string;
}

export interface ProviderSshKeySummary {
  id: string;
  title: string;
  keyPreview: string;
  fingerprint?: string;
  createdAt?: string;
}

export async function requestGenerateSshKeypair(
  algorithm: 'ed25519' | 'rsa',
  comment: string
): Promise<GeneratedSshKeypairResponse> {
  return apiJson<GeneratedSshKeypairResponse>('/api/ssh/generate-keypair', {
    method: 'POST',
    body: JSON.stringify({ algorithm, comment }),
  });
}

export async function fetchProviderSshKeys(
  provider: GitProviderId
): Promise<ProviderSshKeySummary[]> {
  const data = await apiJson<{ keys: ProviderSshKeySummary[] }>(
    `/api/providers/${provider}/ssh-keys`
  );
  return data.keys;
}

export async function uploadProviderSshKey(
  provider: GitProviderId,
  title: string,
  publicKey: string
): Promise<ProviderSshKeySummary> {
  const data = await apiJson<{ key: ProviderSshKeySummary }>(
    `/api/providers/${provider}/ssh-keys`,
    {
      method: 'POST',
      body: JSON.stringify({ title, publicKey }),
    }
  );
  return data.key;
}

export type ReleaseAssetCategory =
  | 'macos'
  | 'windows'
  | 'linux-deb'
  | 'linux-rpm'
  | 'linux-appimage'
  | 'linux-flatpak'
  | 'vscode'
  | 'checksums'
  | 'archive';

export interface ReleaseAssetInfo {
  id: number;
  name: string;
  size: number;
  downloadCount: number;
  downloadUrl: string;
  category: ReleaseAssetCategory;
  format: string;
  arch: string;
}

export interface LatestReleaseResponse {
  configuredRepo: string;
  message?: string;
  release: {
    tagName: string;
    name: string;
    publishedAt: string;
    htmlUrl: string;
    assets: ReleaseAssetInfo[];
  } | null;
}

function classifyAssetClientSide(fileName: string): {
  category: ReleaseAssetCategory;
  format: string;
  arch: string;
} {
  const lower = fileName.toLowerCase();
  const arch = lower.includes('universal')
    ? 'Universal (Apple Silicon + Intel)'
    : lower.includes('arm64') || lower.includes('aarch64')
      ? 'ARM64'
      : lower.includes('x64') || lower.includes('x86_64') || lower.includes('amd64')
        ? 'x64'
        : 'All';
  if (lower.endsWith('.dmg')) return { category: 'macos', format: 'macOS Installer (.dmg)', arch };
  if (lower.endsWith('.exe')) return { category: 'windows', format: 'Windows Setup (.exe)', arch };
  if (lower.endsWith('.msi')) return { category: 'windows', format: 'Windows MSI (.msi)', arch };
  if (lower.endsWith('.deb')) return { category: 'linux-deb', format: 'Debian / Ubuntu (.deb)', arch };
  if (lower.endsWith('.rpm')) return { category: 'linux-rpm', format: 'Fedora / RHEL / SUSE (.rpm)', arch };
  if (lower.endsWith('.appimage')) return { category: 'linux-appimage', format: 'Linux Portable (.AppImage)', arch };
  if (lower.endsWith('.flatpak')) return { category: 'linux-flatpak', format: 'Linux Flatpak (.flatpak)', arch };
  if (lower.endsWith('.vsix')) return { category: 'vscode', format: 'VS Code Extension (.vsix)', arch: 'All' };
  if (lower.includes('sha256')) return { category: 'checksums', format: 'SHA-256 Checksums', arch: 'All' };
  return { category: 'archive', format: 'Portable Archive (.zip)', arch };
}

export async function fetchLatestRelease(repo?: string): Promise<LatestReleaseResponse> {
  const cleaned = repo?.trim() || '';
  const qs = cleaned ? `?repo=${encodeURIComponent(cleaned)}` : '';
  try {
    return await apiJson<LatestReleaseResponse>(`/api/releases/latest${qs}`);
  } catch (err) {
    // Static hosting fallback (e.g. GitHub Pages client-only web demo)
    if (!cleaned || !/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleaned)) {
      return {
        configuredRepo: cleaned,
        release: null,
        message: 'Enter your GitHub repository (owner/repo) to load published installers.',
      };
    }
    const ghResp = await fetch(`https://api.github.com/repos/${cleaned}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (ghResp.status === 404) {
      return {
        configuredRepo: cleaned,
        release: null,
        message: `No published GitHub Releases found yet for ${cleaned}.`,
      };
    }
    if (!ghResp.ok) {
      throw err instanceof Error ? err : new Error(`GitHub Releases API returned ${ghResp.status}`);
    }
    const raw = (await ghResp.json()) as {
      tag_name: string;
      name?: string;
      published_at?: string;
      html_url: string;
      assets?: Array<{
        id: number;
        name: string;
        size: number;
        download_count: number;
        browser_download_url: string;
      }>;
    };
    return {
      configuredRepo: cleaned,
      release: {
        tagName: raw.tag_name,
        name: raw.name || raw.tag_name,
        publishedAt: raw.published_at || '',
        htmlUrl: raw.html_url,
        assets: (raw.assets ?? []).map((a) => ({
          id: a.id,
          name: a.name,
          size: a.size,
          downloadCount: a.download_count,
          downloadUrl: a.browser_download_url,
          ...classifyAssetClientSide(a.name),
        })),
      },
    };
  }
}

export async function fetchAiBackends(): Promise<AiBackendStatus[]> {
  const data = await apiJson<{ backends: AiBackendStatus[] }>('/api/ai/status');
  return data.backends;
}

export async function requestAiCommitMessage(payload: {
  backend: AiProviderBackend;
  style: CommitStyle;
  branchName: string;
  changes: Array<{ path: string; status: string; diffPreview: string }>;
}): Promise<{ summary: string; body: string }> {
  return apiJson<{ summary: string; body: string }>('/api/ai/commit-message', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function requestAiConflictAdvice(payload: {
  backend: AiProviderBackend;
  path: string;
  targetBranch: string;
  sourceBranch: string;
  baseContent: string;
  oursContent: string;
  theirsContent: string;
  conflictBlocks: Array<{
    id: string;
    baseLines: string[];
    oursLines: string[];
    theirsLines: string[];
  }>;
}): Promise<ConflictAdviceResponse> {
  return apiJson<ConflictAdviceResponse>('/api/ai/conflict-advice', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function requestAiMergeReview(payload: {
  backend: AiProviderBackend;
  sourceBranch: string;
  targetBranch: string;
  title: string;
  changes: Array<{ path: string; status: string; diffPreview: string }>;
}): Promise<MergeReviewAdviceResponse> {
  return apiJson<MergeReviewAdviceResponse>('/api/ai/merge-review', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface FileHistoryAiSummaryResponse {
  overview: string;
  evolutionHighlights: string[];
  stabilityNote: string;
}

export async function requestAiFileHistorySummary(payload: {
  backend: AiProviderBackend;
  path: string;
  entries: Array<{
    shortId: string;
    date: string;
    author: string;
    status: string;
    additions: number;
    deletions: number;
    summary: string;
    symbols: string[];
  }>;
}): Promise<FileHistoryAiSummaryResponse> {
  return apiJson<FileHistoryAiSummaryResponse>('/api/ai/file-history-summary', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function makeAuthor(name: string, email: string, idx: number): GitAuthor {
  const parts = (name || 'Dev').trim().split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : (parts[0] || 'DV').slice(0, 2).toUpperCase();
  return {
    name: name || 'Contributor',
    email: email || '',
    initials,
    color: LANE_COLORS[idx % LANE_COLORS.length],
  };
}

/**
 * Converts a real cloned payload from GitHub, GitLab, or Bitbucket into a full interactive RepoState.
 */
export function hydrateClonedRepo(payload: ClonedRepoPayload): RepoState {
  const commits: Record<string, GitCommit> = {};
  const knownIds = new Set(payload.commits.map((c) => c.id));

  payload.commits.forEach((c, idx) => {
    commits[c.id] = {
      id: c.id,
      shortId: c.shortId,
      summary: c.summary,
      body: c.body,
      author: makeAuthor(c.authorName, c.authorEmail, idx),
      timestamp: c.timestamp,
      parents: c.parents.filter((p) => knownIds.has(p)),
      files: { ...payload.headFiles },
    };
  });

  // Ensure at least one commit exists
  if (Object.keys(commits).length === 0) {
    const fallbackId = '0000000000000000000000000000000000000001';
    commits[fallbackId] = {
      id: fallbackId,
      shortId: '0000001',
      summary: 'Initial imported snapshot',
      body: '',
      author: makeAuthor('Gitdrasil User', '', 0),
      timestamp: Date.now(),
      parents: [],
      files: { ...payload.headFiles },
    };
  }

  const fallbackHead = payload.commits[0]?.id ?? Object.keys(commits)[0];
  const branches: RepoState['branches'] = {};
  const remoteBranches: RepoState['remoteBranches'] = {};

  payload.branches.forEach((b, idx) => {
    // Only wire branches whose tip commit is in our fetched history (or synthesize stub tip)
    let tipId = b.commitId;
    if (!commits[tipId]) {
      commits[tipId] = {
        id: tipId,
        shortId: tipId.slice(0, 7),
        summary: `Branch tip (${b.name})`,
        body: '',
        author: makeAuthor(payload.fullName.split('/')[0], '', idx + 1),
        timestamp: Date.now() - (idx + 1) * 3600_000,
        parents: fallbackHead ? [fallbackHead] : [],
        files: { ...payload.headFiles },
      };
    }

    const remoteFull = `origin/${b.name}`;
    remoteBranches[remoteFull] = {
      remote: 'origin',
      name: b.name,
      fullName: remoteFull,
      commitId: tipId,
    };

    if (b.name === payload.defaultBranch || idx < 4) {
      branches[b.name] = {
        name: b.name,
        commitId: tipId,
        upstream: remoteFull,
        color: LANE_COLORS[idx % LANE_COLORS.length],
      };
    }
  });

  if (!branches[payload.defaultBranch]) {
    branches[payload.defaultBranch] = {
      name: payload.defaultBranch,
      commitId: fallbackHead,
      upstream: `origin/${payload.defaultBranch}`,
      color: LANE_COLORS[0],
    };
    remoteBranches[`origin/${payload.defaultBranch}`] = {
      remote: 'origin',
      name: payload.defaultBranch,
      fullName: `origin/${payload.defaultBranch}`,
      commitId: fallbackHead,
    };
  }

  const tags: RepoState['tags'] = {};
  for (const t of payload.tags) {
    if (commits[t.commitId]) {
      tags[t.name] = {
        name: t.name,
        commitId: t.commitId,
        createdAt: commits[t.commitId].timestamp,
      };
    }
  }

  const pullRequests: RepoState['pullRequests'] = payload.pullRequests.map((pr, i) => ({
    id: pr.id,
    title: pr.title,
    description: pr.description,
    sourceBranch: pr.sourceBranch,
    targetBranch: pr.targetBranch,
    author: makeAuthor(pr.authorName, '', i + 2),
    status: 'open',
    createdAt: pr.createdAt,
    checksPassed: true,
  }));

  return {
    id: `repo-${payload.provider}-${payload.fullName.replace(/[^a-zA-Z0-9]/g, '-')}-${Date.now()}`,
    name: payload.name,
    description: `${payload.isPrivate ? 'Private' : 'Public'} · ${payload.provider} · ${payload.fullName}`,
    remoteUrl: payload.remoteUrl,
    defaultBranch: payload.defaultBranch,
    currentUser: makeAuthor('Gitdrasil Developer', 'dev@gitdrasil.local', 0),
    commits,
    branches,
    remoteBranches,
    tags,
    stashes: [],
    pullRequests,
    head: { type: 'branch', ref: payload.defaultBranch },
    workingTree: { ...payload.headFiles },
    stagingIndex: { ...payload.headFiles },
    mergeState: null,
    pendingRemoteCommits: [],
    pendingRemoteRefs: {},
    undoStack: [],
    redoStack: [],
  };
}
