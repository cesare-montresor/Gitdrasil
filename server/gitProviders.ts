import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GitProviderId, ProviderUserInfo } from './oauthHelpers.ts';
import { assertSafePublicHttpsUrl } from './sshHelpers.ts';

const execFileAsync = promisify(execFile);

export type CustomGitFlavor =
  | 'gitea'
  | 'forgejo'
  | 'gitlab-self'
  | 'github-enterprise'
  | 'generic';

export interface ProviderOAuthConfig {
  id: GitProviderId;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  useBasicAuthForToken?: boolean;
  usePkce?: boolean;
  developerPortalUrl: string;
  baseUrl?: string;
  apiFlavor?: CustomGitFlavor;
  supportsSshKeyApi?: boolean;
}

export interface ProviderSshKeySummary {
  id: string;
  title: string;
  keyPreview: string;
  fingerprint?: string;
  createdAt?: string;
}

function getCustomFlavor(): CustomGitFlavor {
  const raw = (process.env['CUSTOM_GIT_API_FLAVOR'] || 'gitea').trim().toLowerCase();
  if (
    raw === 'gitea' ||
    raw === 'forgejo' ||
    raw === 'gitlab-self' ||
    raw === 'github-enterprise' ||
    raw === 'generic'
  ) {
    return raw;
  }
  return 'gitea';
}

function getCustomBaseUrl(): string {
  return (process.env['CUSTOM_GIT_BASE_URL'] || '').trim().replace(/\/+$/, '');
}

export function getProviderConfig(provider: GitProviderId): ProviderOAuthConfig {
  if (provider === 'github') {
    return {
      id: 'github',
      label: 'GitHub',
      authorizeUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      scope: 'repo read:user user:email write:public_key',
      clientIdEnv: 'GITHUB_CLIENT_ID',
      clientSecretEnv: 'GITHUB_CLIENT_SECRET',
      developerPortalUrl: 'https://github.com/settings/developers',
      baseUrl: 'https://github.com',
      supportsSshKeyApi: true,
    };
  }
  if (provider === 'gitlab') {
    return {
      id: 'gitlab',
      label: 'GitLab',
      authorizeUrl: 'https://gitlab.com/oauth/authorize',
      tokenUrl: 'https://gitlab.com/oauth/token',
      scope: 'api read_user read_repository',
      clientIdEnv: 'GITLAB_CLIENT_ID',
      clientSecretEnv: 'GITLAB_CLIENT_SECRET',
      developerPortalUrl: 'https://gitlab.com/-/user_settings/applications',
      baseUrl: 'https://gitlab.com',
      supportsSshKeyApi: true,
    };
  }
  if (provider === 'bitbucket') {
    return {
      id: 'bitbucket',
      label: 'Atlassian Bitbucket',
      authorizeUrl: 'https://bitbucket.org/site/oauth2/authorize',
      tokenUrl: 'https://bitbucket.org/site/oauth2/access_token',
      scope: 'repository account pullrequest',
      clientIdEnv: 'BITBUCKET_CLIENT_ID',
      clientSecretEnv: 'BITBUCKET_CLIENT_SECRET',
      useBasicAuthForToken: true,
      developerPortalUrl: 'https://bitbucket.org/account/settings/app-authorizations/',
      baseUrl: 'https://bitbucket.org',
      supportsSshKeyApi: true,
    };
  }

  // Self-Hosted / Custom Standard OAuth 2.0 + Git Server
  const flavor = getCustomFlavor();
  const base = getCustomBaseUrl();
  const label =
    (process.env['CUSTOM_GIT_LABEL'] || '').trim() ||
    (flavor === 'forgejo'
      ? 'Forgejo (Self-Hosted)'
      : flavor === 'gitlab-self'
        ? 'GitLab Self-Managed'
        : flavor === 'github-enterprise'
          ? 'GitHub Enterprise Server'
          : flavor === 'generic'
            ? 'Custom OAuth2 + Git'
            : 'Gitea / Self-Hosted Git');

  let defaultAuthorize = base ? `${base}/login/oauth/authorize` : '';
  let defaultToken = base ? `${base}/login/oauth/access_token` : '';
  let defaultScope = 'read:user write:user read:repository write:repository';
  let devPortal = base ? `${base}/user/settings/applications` : 'https://docs.gitea.com/development/oauth2-provider';

  if (flavor === 'gitlab-self') {
    defaultAuthorize = base ? `${base}/oauth/authorize` : '';
    defaultToken = base ? `${base}/oauth/token` : '';
    defaultScope = 'api read_user read_repository';
    devPortal = base ? `${base}/-/user_settings/applications` : 'https://docs.gitlab.com/ee/integration/oauth_provider.html';
  } else if (flavor === 'github-enterprise') {
    defaultAuthorize = base ? `${base}/login/oauth/authorize` : '';
    defaultToken = base ? `${base}/login/oauth/access_token` : '';
    defaultScope = 'repo read:user user:email write:public_key';
    devPortal = base ? `${base}/settings/developers` : 'https://docs.github.com/en/enterprise-server';
  } else if (flavor === 'generic') {
    defaultScope = 'openid profile email repo';
    devPortal = base || 'https://oauth.net/2/';
  }

  return {
    id: 'custom',
    label,
    authorizeUrl: (process.env['CUSTOM_GIT_OAUTH_AUTHORIZE_URL'] || '').trim() || defaultAuthorize,
    tokenUrl: (process.env['CUSTOM_GIT_OAUTH_TOKEN_URL'] || '').trim() || defaultToken,
    scope: (process.env['CUSTOM_GIT_OAUTH_SCOPE'] || '').trim() || defaultScope,
    clientIdEnv: 'CUSTOM_GIT_CLIENT_ID',
    clientSecretEnv: 'CUSTOM_GIT_CLIENT_SECRET',
    usePkce: true,
    developerPortalUrl: devPortal,
    baseUrl: base || undefined,
    apiFlavor: flavor,
    supportsSshKeyApi: flavor !== 'generic',
  };
}

export function isProviderConfigured(provider: GitProviderId): boolean {
  const cfg = getProviderConfig(provider);
  const hasCreds = Boolean(process.env[cfg.clientIdEnv] && process.env[cfg.clientSecretEnv]);
  if (provider === 'custom') {
    return hasCreds && Boolean(cfg.authorizeUrl && cfg.tokenUrl);
  }
  return hasCreds;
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

const VALID_SEGMENT = /^[a-zA-Z0-9._-]+$/;
const VALID_GITLAB_PATH = /^[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._-]+)+$/;

export function parseRepoSpec(
  provider: GitProviderId,
  rawInput: string
): { fullName: string; owner: string; repo: string } | null {
  let cleaned = rawInput.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!cleaned) return null;

  const cfg = getProviderConfig(provider);
  const expectedHost = cfg.baseUrl ? new URL(cfg.baseUrl).hostname.toLowerCase() : null;

  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase();
      if (expectedHost && host !== expectedHost) {
        return null;
      }
      cleaned = parsed.pathname.replace(/^\/+/, '').replace(/\/+$/, '');
    } catch {
      return null;
    }
  }

  if (cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('?')) {
    return null;
  }

  if (provider === 'gitlab' || (provider === 'custom' && cfg.apiFlavor === 'gitlab-self')) {
    if (!VALID_GITLAB_PATH.test(cleaned)) return null;
    const parts = cleaned.split('/');
    const repo = parts[parts.length - 1];
    const owner = parts.slice(0, -1).join('/');
    return { fullName: cleaned, owner, repo };
  }

  const parts = cleaned.split('/');
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!VALID_SEGMENT.test(owner) || !VALID_SEGMENT.test(repo)) return null;
  return { fullName: `${owner}/${repo}`, owner, repo };
}

async function safeJsonFetch<T>(
  url: string,
  headers: Record<string, string>,
  init?: RequestInit
): Promise<T> {
  const resp = await fetch(url, { ...init, headers });
  if (!resp.ok) {
    const bodyText = await resp.text().catch(() => '');
    let msg = `${resp.status} ${resp.statusText}`;
    try {
      const parsed = JSON.parse(bodyText) as {
        message?: string;
        error?: { message?: string } | string;
      };
      if (typeof parsed.message === 'string') msg = parsed.message;
      else if (typeof parsed.error === 'string') msg = parsed.error;
      else if (parsed.error && typeof parsed.error.message === 'string') msg = parsed.error.message;
    } catch {
      // keep status text
    }
    throw new Error(msg);
  }
  return (await resp.json()) as T;
}

export async function fetchProviderUser(
  provider: GitProviderId,
  accessToken: string
): Promise<ProviderUserInfo> {
  if (provider === 'github') {
    const data = await safeJsonFetch<{
      login: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    }>('https://api.github.com/user', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    });
    return {
      username: data.login,
      name: data.name || data.login,
      email: data.email || `${data.login}@users.noreply.github.com`,
      avatarUrl: data.avatar_url,
    };
  }

  if (provider === 'gitlab') {
    const data = await safeJsonFetch<{
      username: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    }>('https://gitlab.com/api/v4/user', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return {
      username: data.username,
      name: data.name || data.username,
      email: data.email || `${data.username}@users.noreply.gitlab.com`,
      avatarUrl: data.avatar_url,
    };
  }

  if (provider === 'bitbucket') {
    const data = await safeJsonFetch<{
      username: string;
      display_name?: string;
      links?: { avatar?: { href?: string } };
    }>('https://api.bitbucket.org/2.0/user', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return {
      username: data.username,
      name: data.display_name || data.username,
      email: `${data.username}@bitbucket.org`,
      avatarUrl: data.links?.avatar?.href,
    };
  }

  // Custom / Self-Hosted Git Server
  const cfg = getProviderConfig('custom');
  if (!cfg.baseUrl) {
    return {
      username: 'oauth-user',
      name: cfg.label,
      email: 'user@self-hosted.local',
    };
  }
  const safeBase = (await assertSafePublicHttpsUrl(cfg.baseUrl)).origin + new URL(cfg.baseUrl).pathname.replace(/\/+$/, '');
  const flavor = cfg.apiFlavor || 'gitea';

  if (flavor === 'gitlab-self') {
    const data = await safeJsonFetch<{
      username: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    }>(`${safeBase}/api/v4/user`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return {
      username: data.username,
      name: data.name || data.username,
      email: data.email || `${data.username}@${new URL(safeBase).hostname}`,
      avatarUrl: data.avatar_url,
    };
  }

  if (flavor === 'github-enterprise') {
    const data = await safeJsonFetch<{
      login: string;
      name?: string;
      email?: string;
      avatar_url?: string;
    }>(`${safeBase}/api/v3/user`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    });
    return {
      username: data.login,
      name: data.name || data.login,
      email: data.email || `${data.login}@${new URL(safeBase).hostname}`,
      avatarUrl: data.avatar_url,
    };
  }

  if (flavor === 'gitea' || flavor === 'forgejo') {
    const data = await safeJsonFetch<{
      login?: string;
      username?: string;
      full_name?: string;
      email?: string;
      avatar_url?: string;
    }>(`${safeBase}/api/v1/user`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    const login = data.login || data.username || 'user';
    return {
      username: login,
      name: data.full_name || login,
      email: data.email || `${login}@${new URL(safeBase).hostname}`,
      avatarUrl: data.avatar_url,
    };
  }

  return {
    username: 'oauth-user',
    name: `${cfg.label} User`,
    email: `user@${new URL(safeBase).hostname}`,
  };
}

export async function listProviderRepos(
  provider: GitProviderId,
  accessToken: string,
  search = ''
): Promise<RemoteRepoSummary[]> {
  const q = search.trim().toLowerCase();

  if (provider === 'github') {
    const items = await safeJsonFetch<
      Array<{
        id: number;
        full_name: string;
        name: string;
        owner: { login: string };
        description: string | null;
        private: boolean;
        default_branch: string;
        clone_url: string;
        html_url: string;
        updated_at: string;
        language: string | null;
      }>
    >(
      'https://api.github.com/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator,organization_member',
      {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'gitdrasil-git-client',
      }
    );

    return items
      .map((r) => ({
        id: String(r.id),
        provider: 'github' as const,
        fullName: r.full_name,
        name: r.name,
        owner: r.owner.login,
        description: r.description || '',
        isPrivate: Boolean(r.private),
        defaultBranch: r.default_branch || 'main',
        cloneUrl: r.clone_url,
        htmlUrl: r.html_url,
        updatedAt: r.updated_at,
        language: r.language || undefined,
      }))
      .filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }

  if (provider === 'gitlab') {
    const queryParam = q ? `&search=${encodeURIComponent(q)}` : '';
    const items = await safeJsonFetch<
      Array<{
        id: number;
        path_with_namespace: string;
        name: string;
        namespace: { full_path: string };
        description: string | null;
        visibility: string;
        default_branch: string | null;
        http_url_to_repo: string;
        web_url: string;
        last_activity_at: string;
      }>
    >(
      `https://gitlab.com/api/v4/projects?membership=true&order_by=last_activity_at&per_page=50${queryParam}`,
      {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      }
    );

    return items.map((r) => ({
      id: String(r.id),
      provider: 'gitlab' as const,
      fullName: r.path_with_namespace,
      name: r.name,
      owner: r.namespace.full_path,
      description: r.description || '',
      isPrivate: r.visibility !== 'public',
      defaultBranch: r.default_branch || 'main',
      cloneUrl: r.http_url_to_repo,
      htmlUrl: r.web_url,
      updatedAt: r.last_activity_at,
    }));
  }

  if (provider === 'bitbucket') {
    const data = await safeJsonFetch<{
      values: Array<{
        uuid: string;
        full_name: string;
        name: string;
        workspace?: { slug: string };
        description?: string;
        is_private: boolean;
        mainbranch?: { name: string };
        links?: { html?: { href?: string }; clone?: Array<{ name: string; href: string }> };
        updated_on: string;
        language?: string;
      }>;
    }>('https://api.bitbucket.org/2.0/repositories?role=member&sort=-updated_on&pagelen=50', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });

    return (data.values || [])
      .map((r) => {
        const httpsClone = r.links?.clone?.find((c) => c.name === 'https')?.href || '';
        return {
          id: r.uuid,
          provider: 'bitbucket' as const,
          fullName: r.full_name,
          name: r.name,
          owner: r.workspace?.slug || r.full_name.split('/')[0],
          description: r.description || '',
          isPrivate: Boolean(r.is_private),
          defaultBranch: r.mainbranch?.name || 'main',
          cloneUrl: httpsClone || `https://bitbucket.org/${r.full_name}.git`,
          htmlUrl: r.links?.html?.href || `https://bitbucket.org/${r.full_name}`,
          updatedAt: r.updated_on,
          language: r.language || undefined,
        };
      })
      .filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }

  // Custom / Self-Hosted Git Server
  const cfg = getProviderConfig('custom');
  if (!cfg.baseUrl) return [];
  const safeBase = (await assertSafePublicHttpsUrl(cfg.baseUrl)).origin + new URL(cfg.baseUrl).pathname.replace(/\/+$/, '');
  const flavor = cfg.apiFlavor || 'gitea';

  if (flavor === 'gitlab-self') {
    const queryParam = q ? `&search=${encodeURIComponent(q)}` : '';
    const items = await safeJsonFetch<
      Array<{
        id: number;
        path_with_namespace: string;
        name: string;
        namespace: { full_path: string };
        description: string | null;
        visibility: string;
        default_branch: string | null;
        http_url_to_repo: string;
        web_url: string;
        last_activity_at: string;
      }>
    >(
      `${safeBase}/api/v4/projects?membership=true&order_by=last_activity_at&per_page=50${queryParam}`,
      { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }
    );
    return items.map((r) => ({
      id: String(r.id),
      provider: 'custom' as const,
      fullName: r.path_with_namespace,
      name: r.name,
      owner: r.namespace.full_path,
      description: r.description || '',
      isPrivate: r.visibility !== 'public',
      defaultBranch: r.default_branch || 'main',
      cloneUrl: r.http_url_to_repo,
      htmlUrl: r.web_url,
      updatedAt: r.last_activity_at,
    }));
  }

  if (flavor === 'github-enterprise') {
    const items = await safeJsonFetch<
      Array<{
        id: number;
        full_name: string;
        name: string;
        owner: { login: string };
        description: string | null;
        private: boolean;
        default_branch: string;
        clone_url: string;
        html_url: string;
        updated_at: string;
        language: string | null;
      }>
    >(`${safeBase}/api/v3/user/repos?sort=updated&per_page=50`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    });
    return items
      .map((r) => ({
        id: String(r.id),
        provider: 'custom' as const,
        fullName: r.full_name,
        name: r.name,
        owner: r.owner.login,
        description: r.description || '',
        isPrivate: Boolean(r.private),
        defaultBranch: r.default_branch || 'main',
        cloneUrl: r.clone_url,
        htmlUrl: r.html_url,
        updatedAt: r.updated_at,
        language: r.language || undefined,
      }))
      .filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }

  if (flavor === 'gitea' || flavor === 'forgejo') {
    const items = await safeJsonFetch<
      Array<{
        id: number;
        full_name: string;
        name: string;
        owner: { login?: string; username?: string };
        description: string | null;
        private: boolean;
        default_branch: string;
        clone_url: string;
        html_url: string;
        updated_at: string;
        language?: string;
      }>
    >(`${safeBase}/api/v1/user/repos?limit=50`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return items
      .map((r) => ({
        id: String(r.id),
        provider: 'custom' as const,
        fullName: r.full_name,
        name: r.name,
        owner: r.owner?.login || r.owner?.username || r.full_name.split('/')[0],
        description: r.description || '',
        isPrivate: Boolean(r.private),
        defaultBranch: r.default_branch || 'main',
        cloneUrl: r.clone_url,
        htmlUrl: r.html_url,
        updatedAt: r.updated_at,
        language: r.language || undefined,
      }))
      .filter((r) => !q || r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }

  return [];
}

/**
 * Lists SSH public keys registered on the user's connected Git provider account.
 */
export async function listProviderSshKeys(
  provider: GitProviderId,
  accessToken: string
): Promise<ProviderSshKeySummary[]> {
  if (provider === 'github') {
    const items = await safeJsonFetch<
      Array<{ id: number; title: string; key: string; created_at?: string }>
    >('https://api.github.com/user/keys', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    });
    return items.map((k) => ({
      id: String(k.id),
      title: k.title || 'SSH Key',
      keyPreview: `${k.key.slice(0, 44)}...`,
      createdAt: k.created_at,
    }));
  }

  if (provider === 'gitlab') {
    const items = await safeJsonFetch<
      Array<{ id: number; title: string; key: string; created_at?: string }>
    >('https://gitlab.com/api/v4/user/keys', {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return items.map((k) => ({
      id: String(k.id),
      title: k.title || 'SSH Key',
      keyPreview: `${k.key.slice(0, 44)}...`,
      createdAt: k.created_at,
    }));
  }

  if (provider === 'bitbucket') {
    const user = await fetchProviderUser('bitbucket', accessToken);
    const data = await safeJsonFetch<{
      values: Array<{ uuid: string; label?: string; key: string; created_on?: string }>;
    }>(`https://api.bitbucket.org/2.0/users/${encodeURIComponent(user.username)}/ssh-keys`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return (data.values || []).map((k) => ({
      id: k.uuid,
      title: k.label || 'SSH Key',
      keyPreview: `${k.key.slice(0, 44)}...`,
      createdAt: k.created_on,
    }));
  }

  const cfg = getProviderConfig('custom');
  if (!cfg.baseUrl || cfg.apiFlavor === 'generic') return [];
  const safeBase = (await assertSafePublicHttpsUrl(cfg.baseUrl)).origin + new URL(cfg.baseUrl).pathname.replace(/\/+$/, '');

  if (cfg.apiFlavor === 'gitlab-self') {
    const items = await safeJsonFetch<
      Array<{ id: number; title: string; key: string; created_at?: string }>
    >(`${safeBase}/api/v4/user/keys`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    });
    return items.map((k) => ({
      id: String(k.id),
      title: k.title || 'SSH Key',
      keyPreview: `${k.key.slice(0, 44)}...`,
      createdAt: k.created_at,
    }));
  }

  if (cfg.apiFlavor === 'github-enterprise') {
    const items = await safeJsonFetch<
      Array<{ id: number; title: string; key: string; created_at?: string }>
    >(`${safeBase}/api/v3/user/keys`, {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    });
    return items.map((k) => ({
      id: String(k.id),
      title: k.title || 'SSH Key',
      keyPreview: `${k.key.slice(0, 44)}...`,
      createdAt: k.created_at,
    }));
  }

  // Gitea / Forgejo
  const items = await safeJsonFetch<
    Array<{ id: number; title: string; key: string; fingerprint?: string; created_at?: string }>
  >(`${safeBase}/api/v1/user/keys`, {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
  });
  return items.map((k) => ({
    id: String(k.id),
    title: k.title || 'SSH Key',
    keyPreview: `${k.key.slice(0, 44)}...`,
    fingerprint: k.fingerprint,
    createdAt: k.created_at,
  }));
}

/**
 * Uploads an OpenSSH public key directly to the connected Git provider account.
 */
export async function addProviderSshKey(
  provider: GitProviderId,
  accessToken: string,
  title: string,
  publicKey: string
): Promise<ProviderSshKeySummary> {
  const safeTitle = title.trim().slice(0, 80) || 'Gitdrasil SSH Key';

  if (provider === 'github') {
    const created = await safeJsonFetch<{ id: number; title: string; key: string; created_at?: string }>(
      'https://api.github.com/user/keys',
      {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'gitdrasil-git-client',
      },
      { method: 'POST', body: JSON.stringify({ title: safeTitle, key: publicKey }) }
    );
    return {
      id: String(created.id),
      title: created.title,
      keyPreview: `${created.key.slice(0, 44)}...`,
      createdAt: created.created_at,
    };
  }

  if (provider === 'gitlab') {
    const created = await safeJsonFetch<{ id: number; title: string; key: string; created_at?: string }>(
      'https://gitlab.com/api/v4/user/keys',
      {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      { method: 'POST', body: JSON.stringify({ title: safeTitle, key: publicKey }) }
    );
    return {
      id: String(created.id),
      title: created.title,
      keyPreview: `${created.key.slice(0, 44)}...`,
      createdAt: created.created_at,
    };
  }

  if (provider === 'bitbucket') {
    const user = await fetchProviderUser('bitbucket', accessToken);
    const created = await safeJsonFetch<{ uuid: string; label?: string; key: string; created_on?: string }>(
      `https://api.bitbucket.org/2.0/users/${encodeURIComponent(user.username)}/ssh-keys`,
      {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      { method: 'POST', body: JSON.stringify({ label: safeTitle, key: publicKey }) }
    );
    return {
      id: created.uuid,
      title: created.label || safeTitle,
      keyPreview: `${created.key.slice(0, 44)}...`,
      createdAt: created.created_on,
    };
  }

  const cfg = getProviderConfig('custom');
  if (!cfg.baseUrl || cfg.apiFlavor === 'generic') {
    throw new Error('This custom OAuth server does not expose a standard SSH key upload API.');
  }
  const safeBase = (await assertSafePublicHttpsUrl(cfg.baseUrl)).origin + new URL(cfg.baseUrl).pathname.replace(/\/+$/, '');

  const endpoint =
    cfg.apiFlavor === 'gitlab-self'
      ? `${safeBase}/api/v4/user/keys`
      : cfg.apiFlavor === 'github-enterprise'
        ? `${safeBase}/api/v3/user/keys`
        : `${safeBase}/api/v1/user/keys`;

  const created = await safeJsonFetch<{
    id: number;
    title: string;
    key: string;
    fingerprint?: string;
    created_at?: string;
  }>(
    endpoint,
    {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'gitdrasil-git-client',
    },
    { method: 'POST', body: JSON.stringify({ title: safeTitle, key: publicKey }) }
  );

  return {
    id: String(created.id),
    title: created.title || safeTitle,
    keyPreview: `${(created.key || publicKey).slice(0, 44)}...`,
    fingerprint: created.fingerprint,
    createdAt: created.created_at,
  };
}

/**
 * Shallow-clones any standard public Git repository over HTTPS (e.g., Codeberg, self-hosted Gitea/Forgejo,
 * SourceHut, corporate HTTPS Git hosts) into a temporary directory, extracts commits/branches/files,
 * and immediately deletes the temporary directory.
 */
export async function cloneStandardGitOverHttps(
  rawHttpsUrl: string,
  bearerToken?: string
): Promise<ClonedRepoPayload> {
  const safeUrl = await assertSafePublicHttpsUrl(rawHttpsUrl);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitdrasil-clone-'));

  try {
    const gitArgs: string[] = [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'protocol.file.allow=never',
    ];
    if (bearerToken) {
      const basic = Buffer.from(`oauth2:${bearerToken}`, 'utf8').toString('base64');
      gitArgs.push('-c', `http.extraHeader=Authorization: Basic ${basic}`);
    }
    gitArgs.push('clone', '--depth=25', '--no-submodules', '--', safeUrl.toString(), tmpDir);

    await execFileAsync('git', gitArgs, {
      timeout: 20_000,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });

    const headBranchOut = await execFileAsync('git', ['-C', tmpDir, 'rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ({
      stdout: 'main',
    }));
    const defaultBranch = headBranchOut.stdout.trim() || 'main';

    const logOut = await execFileAsync('git', [
      '-C',
      tmpDir,
      'log',
      '--all',
      '--max-count=25',
      '--pretty=format:%H\x1f%h\x1f%P\x1f%an\x1f%ae\x1f%at\x1f%s\x1f%b\x1e',
    ]).catch(() => ({ stdout: '' }));

    const commits = logOut.stdout
      .split('\x1e')
      .map((b) => b.trim())
      .filter(Boolean)
      .map((block) => {
        const [id, shortId, parentsRaw, authorName, authorEmail, ts, summary, body] = block.split('\x1f');
        return {
          id,
          shortId: shortId || id.slice(0, 7),
          summary: summary || 'Commit',
          body: (body || '').trim(),
          authorName: authorName || 'Author',
          authorEmail: authorEmail || '',
          timestamp: (Number.parseInt(ts || '0', 10) || Math.floor(Date.now() / 1000)) * 1000,
          parents: parentsRaw ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [],
        };
      });

    const refsOut = await execFileAsync('git', [
      '-C',
      tmpDir,
      'for-each-ref',
      '--format=%(refname)\x1f%(refname:short)\x1f%(objectname)',
      'refs/heads',
      'refs/remotes/origin',
      'refs/tags',
    ]).catch(() => ({ stdout: '' }));

    const branchesMap = new Map<string, string>();
    const tags: Array<{ name: string; commitId: string }> = [];
    for (const line of refsOut.stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [fullRef, shortRef, sha] = line.split('\x1f');
      if (!fullRef || shortRef.endsWith('/HEAD')) continue;
      if (fullRef.startsWith('refs/tags/')) {
        tags.push({ name: shortRef, commitId: sha });
      } else if (fullRef.startsWith('refs/heads/')) {
        branchesMap.set(shortRef, sha);
      } else if (fullRef.startsWith('refs/remotes/origin/')) {
        const name = shortRef.replace(/^origin\//, '');
        if (!branchesMap.has(name)) branchesMap.set(name, sha);
      }
    }

    const headFiles: Record<string, string> = {};
    const lsOut = await execFileAsync('git', ['-C', tmpDir, 'ls-files']).catch(() => ({ stdout: '' }));
    const candidates = lsOut.stdout
      .split(/\r?\n/)
      .map((f) => f.trim())
      .filter(
        (f) =>
          f &&
          !f.includes('node_modules/') &&
          !/\.(png|jpg|jpeg|gif|webp|ico|pdf|zip|lock|woff2?|ttf|wasm|svg)$/i.test(f)
      )
      .slice(0, 14);

    for (const rel of candidates) {
      try {
        const abs = path.resolve(tmpDir, rel);
        if (!abs.startsWith(tmpDir + path.sep)) continue;
        const stat = await fs.stat(abs);
        if (stat.size > 48_000) continue;
        const text = await fs.readFile(abs, 'utf8');
        if (!text.includes('\u0000')) {
          headFiles[rel] = text;
        }
      } catch {
        // skip unreadable file
      }
    }

    const cleanPath = safeUrl.pathname.replace(/^\/+/, '').replace(/\.git$/i, '').replace(/\/+$/, '');
    const repoName = cleanPath.split('/').pop() || safeUrl.hostname;
    if (Object.keys(headFiles).length === 0) {
      headFiles['README.md'] = `# ${cleanPath || repoName}\n\nCloned via HTTPS from ${safeUrl.hostname}.\n`;
    }

    return {
      provider: 'custom',
      fullName: `${safeUrl.hostname}/${cleanPath || repoName}`,
      name: repoName,
      description: `Git HTTPS (${safeUrl.hostname})`,
      remoteUrl: safeUrl.toString(),
      defaultBranch,
      isPrivate: Boolean(bearerToken),
      commits,
      branches: Array.from(branchesMap.entries()).map(([name, commitId]) => ({ name, commitId })),
      tags,
      pullRequests: [],
      headFiles,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function cloneProviderRepo(
  provider: GitProviderId,
  rawRepoSpec: string,
  accessToken?: string
): Promise<ClonedRepoPayload> {
  if (provider === 'custom') {
    const trimmed = rawRepoSpec.trim();
    if (trimmed.startsWith('https://')) {
      return cloneStandardGitOverHttps(trimmed, accessToken);
    }
    const cfg = getProviderConfig('custom');
    if (!cfg.baseUrl) {
      throw new Error(
        'Enter a full public HTTPS Git URL (e.g. https://codeberg.org/owner/repo.git) or set CUSTOM_GIT_BASE_URL in Secrets.'
      );
    }
    const parsed = parseRepoSpec('custom', trimmed);
    if (!parsed) {
      throw new Error('Use "owner/repo" or a full HTTPS Git URL (https://host/owner/repo.git).');
    }
    const safeBase = cfg.baseUrl.replace(/\/+$/, '');
    return cloneStandardGitOverHttps(`${safeBase}/${parsed.fullName}.git`, accessToken);
  }

  const parsed = parseRepoSpec(provider, rawRepoSpec);
  if (!parsed) {
    throw new Error(
      `Invalid ${getProviderConfig(provider).label} repository path. Use "owner/repo" or a valid repository URL.`
    );
  }

  if (provider === 'github') {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gitdrasil-git-client',
    };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const base = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
    const meta = await safeJsonFetch<{
      full_name: string;
      name: string;
      description: string | null;
      private: boolean;
      default_branch: string;
      clone_url: string;
    }>(base, headers);

    const [branchesRaw, commitsRaw, tagsRaw, prsRaw] = await Promise.all([
      safeJsonFetch<Array<{ name: string; commit: { sha: string } }>>(`${base}/branches?per_page=15`, headers).catch(() => []),
      safeJsonFetch<
        Array<{
          sha: string;
          commit: { message: string; author: { name: string; email: string; date: string } };
          parents: Array<{ sha: string }>;
        }>
      >(`${base}/commits?per_page=25`, headers).catch(() => []),
      safeJsonFetch<Array<{ name: string; commit: { sha: string } }>>(`${base}/tags?per_page=10`, headers).catch(() => []),
      safeJsonFetch<
        Array<{
          number: number;
          title: string;
          body: string | null;
          head: { ref: string };
          base: { ref: string };
          user: { login: string };
          created_at: string;
        }>
      >(`${base}/pulls?state=open&per_page=10`, headers).catch(() => []),
    ]);

    const headFiles: Record<string, string> = {};
    try {
      const tree = await safeJsonFetch<{
        tree: Array<{ path: string; type: string; size?: number }>;
      }>(`${base}/git/trees/${encodeURIComponent(meta.default_branch)}?recursive=1`, headers);

      const candidates = (tree.tree || [])
        .filter(
          (item) =>
            item.type === 'blob' &&
            (item.size ?? 0) < 48_000 &&
            !item.path.includes('node_modules/') &&
            !/\.(png|jpg|jpeg|gif|webp|ico|pdf|zip|lock|woff2?|ttf|wasm|svg)$/i.test(item.path)
        )
        .slice(0, 14);

      await Promise.all(
        candidates.map(async (item) => {
          try {
            const fileResp = await safeJsonFetch<{ content?: string; encoding?: string }>(
              `${base}/contents/${item.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(meta.default_branch)}`,
              headers
            );
            if (fileResp.content && fileResp.encoding === 'base64') {
              const decoded = Buffer.from(fileResp.content.replace(/\n/g, ''), 'base64').toString('utf8');
              if (!decoded.includes('\u0000')) {
                headFiles[item.path] = decoded;
              }
            }
          } catch {
            // skip individual unreadable blobs
          }
        })
      );
    } catch {
      // empty or bare repo
    }

    if (Object.keys(headFiles).length === 0) {
      headFiles['README.md'] = `# ${meta.full_name}\n\n${meta.description || 'Imported from GitHub.'}\n`;
    }

    return {
      provider: 'github',
      fullName: meta.full_name,
      name: meta.name,
      description: meta.description || `GitHub repository ${meta.full_name}`,
      remoteUrl: meta.clone_url,
      defaultBranch: meta.default_branch || 'main',
      isPrivate: Boolean(meta.private),
      commits: commitsRaw.map((c) => {
        const lines = (c.commit.message || '').split('\n');
        return {
          id: c.sha,
          shortId: c.sha.slice(0, 7),
          summary: lines[0] || 'Commit',
          body: lines.slice(1).join('\n').trim(),
          authorName: c.commit.author?.name || 'Author',
          authorEmail: c.commit.author?.email || '',
          timestamp: Date.parse(c.commit.author?.date || '') || Date.now(),
          parents: (c.parents || []).map((p) => p.sha),
        };
      }),
      branches: branchesRaw.map((b) => ({ name: b.name, commitId: b.commit.sha })),
      tags: tagsRaw.map((t) => ({ name: t.name, commitId: t.commit.sha })),
      pullRequests: prsRaw.map((pr) => ({
        id: pr.number,
        title: pr.title,
        description: pr.body || '',
        sourceBranch: pr.head.ref,
        targetBranch: pr.base.ref,
        authorName: pr.user?.login || 'Contributor',
        createdAt: Date.parse(pr.created_at) || Date.now(),
      })),
      headFiles,
    };
  }

  if (provider === 'gitlab') {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const encodedProject = encodeURIComponent(parsed.fullName);
    const base = `https://gitlab.com/api/v4/projects/${encodedProject}`;
    const meta = await safeJsonFetch<{
      path_with_namespace: string;
      name: string;
      description: string | null;
      visibility: string;
      default_branch: string | null;
      http_url_to_repo: string;
    }>(base, headers);

    const defBranch = meta.default_branch || 'main';
    const [branchesRaw, commitsRaw, tagsRaw, mrsRaw] = await Promise.all([
      safeJsonFetch<Array<{ name: string; commit: { id: string } }>>(`${base}/repository/branches?per_page=15`, headers).catch(() => []),
      safeJsonFetch<
        Array<{
          id: string;
          title: string;
          message: string;
          author_name: string;
          author_email: string;
          committed_date: string;
          parent_ids: string[];
        }>
      >(`${base}/repository/commits?per_page=25`, headers).catch(() => []),
      safeJsonFetch<Array<{ name: string; commit: { id: string } }>>(`${base}/repository/tags?per_page=10`, headers).catch(() => []),
      safeJsonFetch<
        Array<{
          iid: number;
          title: string;
          description: string | null;
          source_branch: string;
          target_branch: string;
          author: { name: string };
          created_at: string;
        }>
      >(`${base}/merge_requests?state=opened&per_page=10`, headers).catch(() => []),
    ]);

    const headFiles: Record<string, string> = {};
    try {
      const tree = await safeJsonFetch<Array<{ path: string; type: string }>>(
        `${base}/repository/tree?ref=${encodeURIComponent(defBranch)}&recursive=true&per_page=30`,
        headers
      );
      const candidates = tree
        .filter(
          (item) =>
            item.type === 'blob' &&
            !item.path.includes('node_modules/') &&
            !/\.(png|jpg|jpeg|gif|webp|ico|pdf|zip|lock|woff2?|ttf|wasm|svg)$/i.test(item.path)
        )
        .slice(0, 12);

      await Promise.all(
        candidates.map(async (item) => {
          try {
            const rawUrl = `${base}/repository/files/${encodeURIComponent(item.path)}/raw?ref=${encodeURIComponent(defBranch)}`;
            const resp = await fetch(rawUrl, { headers });
            if (resp.ok) {
              const text = await resp.text();
              if (text.length < 60_000 && !text.includes('\u0000')) {
                headFiles[item.path] = text;
              }
            }
          } catch {
            // skip
          }
        })
      );
    } catch {
      // ignore
    }

    if (Object.keys(headFiles).length === 0) {
      headFiles['README.md'] = `# ${meta.path_with_namespace}\n\n${meta.description || 'Imported from GitLab.'}\n`;
    }

    return {
      provider: 'gitlab',
      fullName: meta.path_with_namespace,
      name: meta.name,
      description: meta.description || `GitLab project ${meta.path_with_namespace}`,
      remoteUrl: meta.http_url_to_repo,
      defaultBranch: defBranch,
      isPrivate: meta.visibility !== 'public',
      commits: commitsRaw.map((c) => {
        const lines = (c.message || c.title || '').split('\n');
        return {
          id: c.id,
          shortId: c.id.slice(0, 7),
          summary: lines[0] || c.title || 'Commit',
          body: lines.slice(1).join('\n').trim(),
          authorName: c.author_name || 'Author',
          authorEmail: c.author_email || '',
          timestamp: Date.parse(c.committed_date) || Date.now(),
          parents: c.parent_ids || [],
        };
      }),
      branches: branchesRaw.map((b) => ({ name: b.name, commitId: b.commit.id })),
      tags: tagsRaw.map((t) => ({ name: t.name, commitId: t.commit.id })),
      pullRequests: mrsRaw.map((mr) => ({
        id: mr.iid,
        title: mr.title,
        description: mr.description || '',
        sourceBranch: mr.source_branch,
        targetBranch: mr.target_branch,
        authorName: mr.author?.name || 'Contributor',
        createdAt: Date.parse(mr.created_at) || Date.now(),
      })),
      headFiles,
    };
  }

  // Atlassian Bitbucket
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const base = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  const meta = await safeJsonFetch<{
    full_name: string;
    name: string;
    description?: string;
    is_private: boolean;
    mainbranch?: { name: string };
    links?: { clone?: Array<{ name: string; href: string }> };
  }>(base, headers);

  const defBranch = meta.mainbranch?.name || 'main';
  const [branchesRes, commitsRes, tagsRes, prsRes] = await Promise.all([
    safeJsonFetch<{ values: Array<{ name: string; target: { hash: string } }> }>(`${base}/refs/branches?pagelen=15`, headers).catch(() => ({ values: [] })),
    safeJsonFetch<{
      values: Array<{
        hash: string;
        message: string;
        date: string;
        author: { raw: string; user?: { display_name?: string } };
        parents: Array<{ hash: string }>;
      }>;
    }>(`${base}/commits?pagelen=25`, headers).catch(() => ({ values: [] })),
    safeJsonFetch<{ values: Array<{ name: string; target: { hash: string } }> }>(`${base}/refs/tags?pagelen=10`, headers).catch(() => ({ values: [] })),
    safeJsonFetch<{
      values: Array<{
        id: number;
        title: string;
        description?: string;
        source: { branch: { name: string } };
        destination: { branch: { name: string } };
        author: { display_name: string };
        created_on: string;
      }>;
    }>(`${base}/pullrequests?state=OPEN&pagelen=10`, headers).catch(() => ({ values: [] })),
  ]);

  const headFiles: Record<string, string> = {};
  try {
    const srcList = await safeJsonFetch<{ values: Array<{ path: string; type: string; size?: number }> }>(
      `${base}/src/${encodeURIComponent(defBranch)}/?pagelen=20`,
      headers
    );
    const candidates = (srcList.values || [])
      .filter(
        (item) =>
          item.type === 'commit_file' &&
          (item.size ?? 0) < 48_000 &&
          !/\.(png|jpg|jpeg|gif|webp|ico|pdf|zip|lock|woff2?|ttf|wasm|svg)$/i.test(item.path)
      )
      .slice(0, 10);

    await Promise.all(
      candidates.map(async (item) => {
        try {
          const resp = await fetch(
            `${base}/src/${encodeURIComponent(defBranch)}/${item.path.split('/').map(encodeURIComponent).join('/')}`,
            { headers }
          );
          if (resp.ok) {
            const text = await resp.text();
            if (!text.includes('\u0000')) headFiles[item.path] = text;
          }
        } catch {
          // skip
        }
      })
    );
  } catch {
    // ignore
  }

  if (Object.keys(headFiles).length === 0) {
    headFiles['README.md'] = `# ${meta.full_name}\n\n${meta.description || 'Imported from Atlassian Bitbucket.'}\n`;
  }

  const httpsClone = meta.links?.clone?.find((c) => c.name === 'https')?.href;

  return {
    provider: 'bitbucket',
    fullName: meta.full_name,
    name: meta.name,
    description: meta.description || `Bitbucket repository ${meta.full_name}`,
    remoteUrl: httpsClone || `https://bitbucket.org/${meta.full_name}.git`,
    defaultBranch: defBranch,
    isPrivate: Boolean(meta.is_private),
    commits: (commitsRes.values || []).map((c) => {
      const lines = (c.message || '').split('\n');
      return {
        id: c.hash,
        shortId: c.hash.slice(0, 7),
        summary: lines[0] || 'Commit',
        body: lines.slice(1).join('\n').trim(),
        authorName: c.author?.user?.display_name || c.author?.raw?.split('<')[0]?.trim() || 'Author',
        authorEmail: '',
        timestamp: Date.parse(c.date) || Date.now(),
        parents: (c.parents || []).map((p) => p.hash),
      };
    }),
    branches: (branchesRes.values || []).map((b) => ({ name: b.name, commitId: b.target.hash })),
    tags: (tagsRes.values || []).map((t) => ({ name: t.name, commitId: t.target.hash })),
    pullRequests: (prsRes.values || []).map((pr) => ({
      id: pr.id,
      title: pr.title,
      description: pr.description || '',
      sourceBranch: pr.source?.branch?.name || 'feature',
      targetBranch: pr.destination?.branch?.name || defBranch,
      authorName: pr.author?.display_name || 'Contributor',
      createdAt: Date.parse(pr.created_on) || Date.now(),
    })),
    headFiles,
  };
}
