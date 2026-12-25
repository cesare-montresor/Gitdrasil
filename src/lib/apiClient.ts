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
  authMode?: 'oauth' | 'pat' | null;
}

export interface AuthStatusResponse {
  callbackUrl: string;
  providers: ProviderStatusInfo[];
  backendAvailable?: boolean;
}

export interface DirectProviderSession {
  provider: GitProviderId;
  token: string;
  username: string;
  name: string;
  email: string;
  avatarUrl?: string;
  baseUrl?: string;
  apiFlavor?: string;
}

const DIRECT_SESSIONS_KEY = 'gitdrasil_direct_provider_sessions_v1';

const DEFAULT_PROVIDER_CATALOG: ProviderStatusInfo[] = [
  {
    id: 'github',
    label: 'GitHub',
    configured: false,
    connected: false,
    user: null,
    clientIdEnv: 'GITHUB_CLIENT_ID',
    clientSecretEnv: 'GITHUB_CLIENT_SECRET',
    developerPortalUrl: 'https://github.com/settings/developers',
    supportsSshKeyApi: true,
    authMode: null,
  },
  {
    id: 'gitlab',
    label: 'GitLab',
    configured: false,
    connected: false,
    user: null,
    clientIdEnv: 'GITLAB_CLIENT_ID',
    clientSecretEnv: 'GITLAB_CLIENT_SECRET',
    developerPortalUrl: 'https://gitlab.com/-/user_settings/applications',
    supportsSshKeyApi: true,
    authMode: null,
  },
  {
    id: 'bitbucket',
    label: 'Bitbucket',
    configured: false,
    connected: false,
    user: null,
    clientIdEnv: 'BITBUCKET_CLIENT_ID',
    clientSecretEnv: 'BITBUCKET_CLIENT_SECRET',
    developerPortalUrl: 'https://bitbucket.org/account/settings/app-authorizations/',
    supportsSshKeyApi: false,
    authMode: null,
  },
  {
    id: 'custom',
    label: 'Self-Hosted / OAuth2',
    configured: false,
    connected: false,
    user: null,
    clientIdEnv: 'CUSTOM_GIT_CLIENT_ID',
    clientSecretEnv: 'CUSTOM_GIT_CLIENT_SECRET',
    developerPortalUrl: 'https://docs.gitea.com/development/oauth2-provider',
    baseUrl: null,
    apiFlavor: 'gitea',
    supportsSshKeyApi: true,
    authMode: null,
  },
];

const DEFAULT_AI_BACKENDS: AiBackendStatus[] = [
  { id: 'gemini', label: 'Google Gemini', model: 'gemini-2.5-flash', configured: false, envVar: 'GEMINI_API_KEY' },
  { id: 'openai', label: 'OpenAI', model: 'gpt-4o-mini', configured: false, envVar: 'OPENAI_API_KEY' },
  { id: 'anthropic', label: 'Anthropic Claude', model: 'claude-3-5-haiku', configured: false, envVar: 'ANTHROPIC_API_KEY' },
];

export function loadDirectProviderSessions(): Partial<Record<GitProviderId, DirectProviderSession>> {
  try {
    const raw = localStorage.getItem(DIRECT_SESSIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<GitProviderId, DirectProviderSession>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDirectProviderSessions(
  sessions: Partial<Record<GitProviderId, DirectProviderSession>>
): void {
  try {
    localStorage.setItem(DIRECT_SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // ignore storage errors
  }
}

export function getDirectProviderSession(provider: GitProviderId): DirectProviderSession | null {
  return loadDirectProviderSessions()[provider] ?? null;
}

export function buildAuthenticatedCloneUrl(
  provider: GitProviderId,
  cloneUrl: string
): string {
  const session = getDirectProviderSession(provider);
  if (!session || !session.token || !cloneUrl.startsWith('https://')) {
    return cloneUrl;
  }
  try {
    const parsed = new URL(cloneUrl);
    if (provider === 'github') {
      parsed.username = 'x-access-token';
      parsed.password = session.token;
    } else if (provider === 'gitlab' || session.apiFlavor === 'gitlab-self') {
      parsed.username = 'oauth2';
      parsed.password = session.token;
    } else if (provider === 'bitbucket') {
      const colonIdx = session.token.indexOf(':');
      if (colonIdx > 0) {
        parsed.username = session.token.slice(0, colonIdx);
        parsed.password = session.token.slice(colonIdx + 1);
      } else {
        parsed.username = 'x-token-auth';
        parsed.password = session.token;
      }
    } else {
      parsed.username = session.username || 'git';
      parsed.password = session.token;
    }
    return parsed.toString();
  } catch {
    return cloneUrl;
  }
}

function getDirectHeaders(
  provider: GitProviderId,
  token: string,
  apiFlavor?: string
): Record<string, string> {
  if (provider === 'github' || apiFlavor === 'github-enterprise') {
    return {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
    };
  }
  if (provider === 'gitlab' || apiFlavor === 'gitlab-self') {
    return {
      'PRIVATE-TOKEN': token,
      Accept: 'application/json',
    };
  }
  if (provider === 'bitbucket') {
    if (token.includes(':')) {
      return {
        Authorization: `Basic ${btoa(token)}`,
        Accept: 'application/json',
      };
    }
    return {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
  }
  return {
    Authorization: `token ${token}`,
    Accept: 'application/json',
  };
}

function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export async function connectProviderWithToken(
  provider: GitProviderId,
  rawToken: string,
  options?: { baseUrl?: string; apiFlavor?: string }
): Promise<DirectProviderSession> {
  const token = rawToken.trim();
  if (!token) {
    throw new Error('Please paste a Personal Access Token.');
  }

  let baseUrl = '';
  let apiFlavor = options?.apiFlavor || 'gitea';
  let userUrl = '';

  if (provider === 'github') {
    userUrl = 'https://api.github.com/user';
  } else if (provider === 'gitlab') {
    userUrl = 'https://gitlab.com/api/v4/user';
  } else if (provider === 'bitbucket') {
    userUrl = 'https://api.bitbucket.org/2.0/user';
  } else {
    baseUrl = normalizeBaseUrl(options?.baseUrl);
    if (!baseUrl) {
      throw new Error('Please enter your self-hosted Git server URL (e.g. https://codeberg.org).');
    }
    if (apiFlavor === 'gitlab-self') {
      userUrl = `${baseUrl}/api/v4/user`;
    } else if (apiFlavor === 'github-enterprise') {
      userUrl = `${baseUrl}/api/v3/user`;
    } else {
      userUrl = `${baseUrl}/api/v1/user`;
    }
  }

  const resp = await fetch(userUrl, {
    headers: getDirectHeaders(provider, token, apiFlavor),
  });
  if (!resp.ok) {
    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`Authentication rejected (${resp.status}). Verify your token and required scopes.`);
    }
    throw new Error(`Provider API returned HTTP ${resp.status}.`);
  }

  const raw = (await resp.json()) as Record<string, unknown>;
  const username = String(
    raw.login ?? raw.username ?? raw.nickname ?? raw.account_id ?? 'user'
  );
  const name = String(raw.name ?? raw.full_name ?? raw.display_name ?? username);
  const email = String(raw.email ?? '');
  const avatarUrl =
    typeof raw.avatar_url === 'string'
      ? raw.avatar_url
      : typeof (raw.links as { avatar?: { href?: string } } | undefined)?.avatar?.href === 'string'
        ? (raw.links as { avatar: { href: string } }).avatar.href
        : undefined;

  const session: DirectProviderSession = {
    provider,
    token,
    username,
    name,
    email,
    avatarUrl,
    baseUrl: baseUrl || undefined,
    apiFlavor: provider === 'custom' ? apiFlavor : undefined,
  };

  const all = loadDirectProviderSessions();
  all[provider] = session;
  saveDirectProviderSessions(all);
  return session;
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
  const directSessions = loadDirectProviderSessions();
  const mergeDirect = (
    providers: ProviderStatusInfo[],
    callbackUrl: string,
    backendAvailable: boolean
  ): AuthStatusResponse => ({
    callbackUrl,
    backendAvailable,
    providers: providers.map((p) => {
      if (p.connected) {
        return { ...p, authMode: 'oauth' as const };
      }
      const direct = directSessions[p.id];
      if (direct) {
        return {
          ...p,
          connected: true,
          authMode: 'pat' as const,
          baseUrl: direct.baseUrl ?? p.baseUrl ?? null,
          apiFlavor: direct.apiFlavor ?? p.apiFlavor ?? null,
          user: {
            username: direct.username,
            name: direct.name,
            email: direct.email,
            avatarUrl: direct.avatarUrl,
          },
        };
      }
      return { ...p, authMode: null };
    }),
  });

  try {
    const server = await apiJson<AuthStatusResponse>('/api/auth/status');
    return mergeDirect(server.providers, server.callbackUrl, true);
  } catch {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost:3000';
    return mergeDirect(DEFAULT_PROVIDER_CATALOG, `${origin}/auth/callback`, false);
  }
}

export async function fetchProviderOAuthUrl(provider: GitProviderId): Promise<{ url: string }> {
  return apiJson<{ url: string }>(`/api/auth/${provider}/url`);
}

export async function disconnectProvider(provider: GitProviderId): Promise<void> {
  const all = loadDirectProviderSessions();
  if (all[provider]) {
    delete all[provider];
    saveDirectProviderSessions(all);
  }
  try {
    await apiJson(`/api/auth/${provider}/logout`, { method: 'POST' });
  } catch {
    // Expected in desktop / static web mode without backend server
  }
}

export async function fetchProviderRepos(
  provider: GitProviderId,
  query = ''
): Promise<RemoteRepoSummary[]> {
  const direct = getDirectProviderSession(provider);
  if (direct) {
    const headers = getDirectHeaders(provider, direct.token, direct.apiFlavor);
    const q = query.trim().toLowerCase();
    let repos: RemoteRepoSummary[] = [];

    if (provider === 'github' || direct.apiFlavor === 'github-enterprise') {
      const apiBase =
        provider === 'github' ? 'https://api.github.com' : `${direct.baseUrl}/api/v3`;
      const resp = await fetch(
        `${apiBase}/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member`,
        { headers }
      );
      if (!resp.ok) throw new Error(`GitHub API error (${resp.status})`);
      const list = (await resp.json()) as Array<Record<string, unknown>>;
      repos = list.map((r) => ({
        id: String(r.id),
        provider,
        fullName: String(r.full_name ?? r.name ?? ''),
        name: String(r.name ?? ''),
        owner: String((r.owner as { login?: string } | undefined)?.login ?? ''),
        description: String(r.description ?? ''),
        isPrivate: Boolean(r.private),
        defaultBranch: String(r.default_branch ?? 'main'),
        cloneUrl: String(r.clone_url ?? ''),
        htmlUrl: String(r.html_url ?? ''),
        updatedAt: String(r.updated_at ?? ''),
        language: typeof r.language === 'string' ? r.language : undefined,
      }));
    } else if (provider === 'gitlab' || direct.apiFlavor === 'gitlab-self') {
      const apiBase =
        provider === 'gitlab' ? 'https://gitlab.com/api/v4' : `${direct.baseUrl}/api/v4`;
      const resp = await fetch(
        `${apiBase}/projects?membership=true&simple=false&order_by=last_activity_at&per_page=100`,
        { headers }
      );
      if (!resp.ok) throw new Error(`GitLab API error (${resp.status})`);
      const list = (await resp.json()) as Array<Record<string, unknown>>;
      repos = list.map((r) => ({
        id: String(r.id),
        provider,
        fullName: String(r.path_with_namespace ?? r.name ?? ''),
        name: String(r.name ?? ''),
        owner: String((r.namespace as { full_path?: string } | undefined)?.full_path ?? ''),
        description: String(r.description ?? ''),
        isPrivate: r.visibility !== 'public',
        defaultBranch: String(r.default_branch ?? 'main'),
        cloneUrl: String(r.http_url_to_repo ?? ''),
        htmlUrl: String(r.web_url ?? ''),
        updatedAt: String(r.last_activity_at ?? ''),
      }));
    } else if (provider === 'bitbucket') {
      const resp = await fetch(
        'https://api.bitbucket.org/2.0/repositories?role=member&sort=-updated_on&pagelen=100',
        { headers }
      );
      if (!resp.ok) throw new Error(`Bitbucket API error (${resp.status})`);
      const data = (await resp.json()) as { values?: Array<Record<string, unknown>> };
      repos = (data.values ?? []).map((r) => {
        const links = r.links as {
          clone?: Array<{ name?: string; href?: string }>;
          html?: { href?: string };
        } | undefined;
        const httpsClone = links?.clone?.find((c) => c.name === 'https')?.href ?? '';
        return {
          id: String(r.uuid ?? r.full_name ?? ''),
          provider,
          fullName: String(r.full_name ?? r.slug ?? ''),
          name: String(r.name ?? r.slug ?? ''),
          owner: String((r.workspace as { slug?: string } | undefined)?.slug ?? ''),
          description: String(r.description ?? ''),
          isPrivate: Boolean(r.is_private),
          defaultBranch: String((r.mainbranch as { name?: string } | undefined)?.name ?? 'main'),
          cloneUrl: httpsClone,
          htmlUrl: links?.html?.href ?? '',
          updatedAt: String(r.updated_on ?? ''),
          language: typeof r.language === 'string' ? r.language : undefined,
        };
      });
    } else {
      const resp = await fetch(`${direct.baseUrl}/api/v1/user/repos?limit=100`, { headers });
      if (!resp.ok) throw new Error(`Server API error (${resp.status})`);
      const list = (await resp.json()) as Array<Record<string, unknown>>;
      repos = list.map((r) => ({
        id: String(r.id),
        provider,
        fullName: String(r.full_name ?? r.name ?? ''),
        name: String(r.name ?? ''),
        owner: String((r.owner as { login?: string; username?: string } | undefined)?.login ?? ''),
        description: String(r.description ?? ''),
        isPrivate: Boolean(r.private),
        defaultBranch: String(r.default_branch ?? 'main'),
        cloneUrl: String(r.clone_url ?? ''),
        htmlUrl: String(r.html_url ?? ''),
        updatedAt: String(r.updated_at ?? ''),
      }));
    }

    return q
      ? repos.filter(
          (r) =>
            r.fullName.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q)
        )
      : repos;
  }

  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const data = await apiJson<{ repos: RemoteRepoSummary[] }>(
    `/api/providers/${provider}/repos${qs}`
  );
  return data.repos;
}

function parseOwnerRepoSpec(spec: string): { owner: string; repo: string } | null {
  const cleaned = spec.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const urlMatch = cleaned.match(/^https?:\/\/[^/]+\/([^/]+)\/([^/]+)$/i);
  if (urlMatch) return { owner: urlMatch[1], repo: urlMatch[2] };
  const sshMatch = cleaned.match(/^git@[^:]+:([^/]+)\/([^/]+)$/i);
  if (sshMatch) return { owner: sshMatch[1], repo: sshMatch[2] };
  const shortMatch = cleaned.match(/^([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)$/);
  if (shortMatch) return { owner: shortMatch[1], repo: shortMatch[2] };
  return null;
}

async function cloneGitHubDirectly(
  repoSpec: string,
  token?: string
): Promise<ClonedRepoPayload> {
  const parsed = parseOwnerRepoSpec(repoSpec);
  if (!parsed) {
    throw new Error('Enter a GitHub repository as owner/repo or https://github.com/owner/repo.');
  }
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const base = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  const repoResp = await fetch(base, { headers });
  if (!repoResp.ok) {
    throw new Error(
      repoResp.status === 404
        ? `Repository "${parsed.owner}/${parsed.repo}" not found (connect a GitHub token for private repos).`
        : `GitHub API returned HTTP ${repoResp.status}.`
    );
  }
  const meta = (await repoResp.json()) as Record<string, unknown>;
  const defaultBranch = String(meta.default_branch ?? 'main');

  const [commitsResp, branchesResp, tagsResp, pullsResp, treeResp] = await Promise.all([
    fetch(`${base}/commits?per_page=40`, { headers }),
    fetch(`${base}/branches?per_page=30`, { headers }),
    fetch(`${base}/tags?per_page=20`, { headers }),
    fetch(`${base}/pulls?state=open&per_page=15`, { headers }),
    fetch(`${base}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`, { headers }),
  ]);

  const rawCommits = commitsResp.ok ? ((await commitsResp.json()) as Array<Record<string, unknown>>) : [];
  const rawBranches = branchesResp.ok ? ((await branchesResp.json()) as Array<Record<string, unknown>>) : [];
  const rawTags = tagsResp.ok ? ((await tagsResp.json()) as Array<Record<string, unknown>>) : [];
  const rawPulls = pullsResp.ok ? ((await pullsResp.json()) as Array<Record<string, unknown>>) : [];
  const rawTree = treeResp.ok
    ? ((await treeResp.json()) as { tree?: Array<{ path: string; type: string; size?: number }> })
    : { tree: [] };

  const headFiles: Record<string, string> = {};
  const textCandidates = (rawTree.tree ?? [])
    .filter((f) => f.type === 'blob' && (f.size ?? 0) < 120_000)
    .slice(0, 14);

  await Promise.all(
    textCandidates.map(async (entry) => {
      try {
        const fileResp = await fetch(
          `${base}/contents/${entry.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(defaultBranch)}`,
          { headers }
        );
        if (!fileResp.ok) return;
        const fileData = (await fileResp.json()) as { content?: string; encoding?: string };
        if (fileData.content && fileData.encoding === 'base64') {
          headFiles[entry.path] = atob(fileData.content.replace(/\n/g, ''));
        }
      } catch {
        // skip binary/unreadable file
      }
    })
  );

  if (Object.keys(headFiles).length === 0) {
    headFiles['README.md'] = `# ${String(meta.name ?? parsed.repo)}\n\n${String(meta.description ?? '')}\n`;
  }

  return {
    provider: 'github',
    fullName: String(meta.full_name ?? `${parsed.owner}/${parsed.repo}`),
    name: String(meta.name ?? parsed.repo),
    description: String(meta.description ?? ''),
    remoteUrl: String(meta.clone_url ?? `https://github.com/${parsed.owner}/${parsed.repo}.git`),
    defaultBranch,
    isPrivate: Boolean(meta.private),
    commits: rawCommits.map((c) => {
      const sha = String(c.sha ?? '');
      const commitObj = (c.commit ?? {}) as Record<string, unknown>;
      const authorObj = (commitObj.author ?? {}) as Record<string, unknown>;
      const msg = String(commitObj.message ?? '');
      const [summary, ...rest] = msg.split('\n');
      return {
        id: sha,
        shortId: sha.slice(0, 7),
        summary: summary || 'Commit',
        body: rest.join('\n').trim(),
        authorName: String(authorObj.name ?? 'Contributor'),
        authorEmail: String(authorObj.email ?? ''),
        timestamp: authorObj.date ? Date.parse(String(authorObj.date)) : Date.now(),
        parents: Array.isArray(c.parents)
          ? (c.parents as Array<{ sha?: string }>).map((p) => String(p.sha ?? '')).filter(Boolean)
          : [],
      };
    }),
    branches: rawBranches.map((b) => ({
      name: String(b.name ?? ''),
      commitId: String((b.commit as { sha?: string } | undefined)?.sha ?? ''),
    })),
    tags: rawTags.map((t) => ({
      name: String(t.name ?? ''),
      commitId: String((t.commit as { sha?: string } | undefined)?.sha ?? ''),
    })),
    pullRequests: rawPulls.map((pr) => ({
      id: Number(pr.number ?? 0),
      title: String(pr.title ?? ''),
      description: String(pr.body ?? ''),
      sourceBranch: String((pr.head as { ref?: string } | undefined)?.ref ?? ''),
      targetBranch: String((pr.base as { ref?: string } | undefined)?.ref ?? defaultBranch),
      authorName: String((pr.user as { login?: string } | undefined)?.login ?? 'Contributor'),
      createdAt: pr.created_at ? Date.parse(String(pr.created_at)) : Date.now(),
    })),
    headFiles,
  };
}

export async function cloneRemoteRepo(
  provider: GitProviderId,
  repoSpec: string
): Promise<ClonedRepoPayload> {
  const direct = getDirectProviderSession(provider);
  if (direct && provider === 'github') {
    return cloneGitHubDirectly(repoSpec, direct.token);
  }
  try {
    const data = await apiJson<{ repository: ClonedRepoPayload }>(
      `/api/providers/${provider}/clone`,
      {
        method: 'POST',
        body: JSON.stringify({ repoSpec }),
      }
    );
    return data.repository;
  } catch (err) {
    if (provider === 'github') {
      return cloneGitHubDirectly(repoSpec, direct?.token);
    }
    throw err;
  }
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
  const direct = getDirectProviderSession(provider);
  if (direct) {
    const headers = getDirectHeaders(provider, direct.token, direct.apiFlavor);
    let url = '';
    if (provider === 'github') url = 'https://api.github.com/user/keys';
    else if (provider === 'gitlab') url = 'https://gitlab.com/api/v4/user/keys';
    else if (provider === 'custom' && direct.baseUrl) {
      url =
        direct.apiFlavor === 'gitlab-self'
          ? `${direct.baseUrl}/api/v4/user/keys`
          : direct.apiFlavor === 'github-enterprise'
            ? `${direct.baseUrl}/api/v3/user/keys`
            : `${direct.baseUrl}/api/v1/user/keys`;
    }
    if (url) {
      const resp = await fetch(url, { headers });
      if (!resp.ok) throw new Error(`Unable to fetch SSH keys (${resp.status})`);
      const list = (await resp.json()) as Array<Record<string, unknown>>;
      return list.map((k) => ({
        id: String(k.id ?? ''),
        title: String(k.title ?? 'SSH Key'),
        keyPreview: String(k.key ?? '').slice(0, 48),
        fingerprint: typeof k.fingerprint === 'string' ? k.fingerprint : undefined,
        createdAt: typeof k.created_at === 'string' ? k.created_at : undefined,
      }));
    }
  }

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
  const direct = getDirectProviderSession(provider);
  if (direct) {
    const headers = {
      ...getDirectHeaders(provider, direct.token, direct.apiFlavor),
      'Content-Type': 'application/json',
    };
    let url = '';
    if (provider === 'github') url = 'https://api.github.com/user/keys';
    else if (provider === 'gitlab') url = 'https://gitlab.com/api/v4/user/keys';
    else if (provider === 'custom' && direct.baseUrl) {
      url =
        direct.apiFlavor === 'gitlab-self'
          ? `${direct.baseUrl}/api/v4/user/keys`
          : direct.apiFlavor === 'github-enterprise'
            ? `${direct.baseUrl}/api/v3/user/keys`
            : `${direct.baseUrl}/api/v1/user/keys`;
    }
    if (url) {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title, key: publicKey }),
      });
      if (!resp.ok) {
        const errBody = (await resp.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || `SSH key upload failed (${resp.status})`);
      }
      const created = (await resp.json()) as Record<string, unknown>;
      return {
        id: String(created.id ?? Date.now()),
        title: String(created.title ?? title),
        keyPreview: String(created.key ?? publicKey).slice(0, 48),
        createdAt: typeof created.created_at === 'string' ? created.created_at : undefined,
      };
    }
  }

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
  try {
    const data = await apiJson<{ backends: AiBackendStatus[] }>('/api/ai/status');
    return data.backends;
  } catch {
    return DEFAULT_AI_BACKENDS;
  }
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
