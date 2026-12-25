import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Globe,
  KeyRound,
  Keyboard,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sliders,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { SshHostProfile, UserSettings } from '../lib/settings';
import {
  DesktopRuntimeInfo,
  NativeLocalSshKey,
  generateNativeSshKey,
  getDesktopRuntimeInfo,
  listNativeSshKeys,
  testNativeSshHost,
} from '../lib/desktopBridge';
import {
  AiBackendStatus,
  AuthStatusResponse,
  GeneratedSshKeypairResponse,
  GitProviderId,
  ProviderSshKeySummary,
  ProviderStatusInfo,
  RemoteRepoSummary,
  buildAuthenticatedCloneUrl,
  cloneRemoteRepo,
  connectProviderWithToken,
  disconnectProvider,
  fetchAiBackends,
  fetchAuthStatus,
  fetchProviderOAuthUrl,
  fetchProviderRepos,
  fetchProviderSshKeys,
  hydrateClonedRepo,
  isTrustedOAuthOrigin,
  requestGenerateSshKeypair,
  uploadProviderSshKey,
} from '../lib/apiClient';
import { RepoState } from '../git/types';
import { ThemeStudio } from './ThemeStudio';
import { ReleaseCenter } from './ReleaseCenter';

export type SettingsTabId =
  | 'general'
  | 'ui'
  | 'git-config'
  | 'integrations'
  | 'ssh'
  | 'terminal'
  | 'desktop'
  | 'shortcuts'
  | 'repo-config';

interface SettingsViewProps {
  initialTab: SettingsTabId;
  initialIntegrationSubTab?: GitProviderId | 'ai';
  activeRepoName?: string;
  isDesktop?: boolean;
  defaultCloneDir?: string;
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onResetSettings: () => void;
  onClonedRepo: (repo: RepoState) => void;
  onCloneNativeRepo?: (
    remoteUrl: string,
    destDir: string,
    options?: { shallow?: boolean; sparse?: boolean }
  ) => Promise<void>;
  onNotify: (message: string, ok?: boolean) => void;
  onExit: () => void;
}

const FALLBACK_PROVIDERS: Record<GitProviderId, ProviderStatusInfo> = {
  github: {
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
  gitlab: {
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
  bitbucket: {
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
  custom: {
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
};

const PROVIDER_TOKEN_HELP: Record<
  GitProviderId,
  { url: string; linkLabel: string; placeholder: string; hint: string }
> = {
  github: {
    url: 'https://github.com/settings/tokens/new?description=Gitdrasil&scopes=repo,read:user,admin:public_key',
    linkLabel: 'Generate GitHub Token',
    placeholder: 'ghp_... or github_pat_...',
    hint: 'Grant repo + read:user scopes (add admin:public_key to upload SSH keys). Saved locally on this device.',
  },
  gitlab: {
    url: 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Gitdrasil&scopes=api,read_user,write_repository',
    linkLabel: 'Generate GitLab Token',
    placeholder: 'glpat-...',
    hint: 'Grant api + read_user scopes. Saved locally on this device.',
  },
  bitbucket: {
    url: 'https://bitbucket.org/account/settings/app-passwords/new',
    linkLabel: 'Create App Password',
    placeholder: 'username:app_password or Bearer token',
    hint: 'Enter username:app_password (with Repositories Read/Write) or a Bitbucket access token.',
  },
  custom: {
    url: 'https://docs.gitea.com/development/api-usage#authentication',
    linkLabel: 'Token Docs',
    placeholder: 'Personal access token for your Git host',
    hint: 'Works with Gitea, Forgejo (Codeberg), GitLab Self-Managed, and GitHub Enterprise.',
  },
};

const NAV_ITEMS: Array<{ id: SettingsTabId; label: string; keywords: string; icon: React.ReactNode }> = [
  { id: 'general', label: 'General', keywords: 'branch fetch clone editor submodules tabs conflict orig', icon: <Sliders className="w-4 h-4" /> },
  { id: 'ui', label: 'UI Customization', keywords: 'theme dark light palette template colors graph diff font', icon: <Palette className="w-4 h-4" /> },
  { id: 'git-config', label: 'Git Config', keywords: 'user name email pull rebase prune gpg signing', icon: <GitBranch className="w-4 h-4" /> },
  { id: 'integrations', label: 'Integrations', keywords: 'github gitlab bitbucket gitea self-hosted oauth ai gemini', icon: <Cloud className="w-4 h-4" /> },
  { id: 'ssh', label: 'SSH & Signing', keywords: 'ssh key ed25519 rsa agent host config', icon: <KeyRound className="w-4 h-4" /> },
  { id: 'terminal', label: 'Editor & Terminal', keywords: 'shell zsh bash fish powershell tab size font', icon: <Terminal className="w-4 h-4" /> },
  { id: 'desktop', label: 'Desktop App & Releases', keywords: 'tauri download dmg exe msi deb rpm appimage flatpak vsix', icon: <Laptop className="w-4 h-4" /> },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', keywords: 'keys hotkeys palette undo redo', icon: <Keyboard className="w-4 h-4" /> },
];

const REPO_NAV_ITEMS: Array<{ id: SettingsTabId; label: string; keywords: string; icon: React.ReactNode }> = [
  { id: 'repo-config', label: 'Encoding, Gitflow & LFS', keywords: 'encoding utf gitflow hooks lfs sparse conflict prevention repo', icon: <ShieldCheck className="w-4 h-4" /> },
];

const SHORTCUTS = [
  { keys: '⌘K / Ctrl+K', action: 'Open Command Palette', category: 'Navigation' },
  { keys: '⌘, / Ctrl+,', action: 'Open Preferences / Settings', category: 'Navigation' },
  { keys: 'Ctrl+`', action: 'Toggle Integrated Git Terminal', category: 'Terminal' },
  { keys: '⌘Z / Ctrl+Z', action: 'Undo Last Git Operation', category: 'Git Actions' },
  { keys: '⇧⌘Z / Ctrl+Shift+Z', action: 'Redo Git Operation', category: 'Git Actions' },
  { keys: 'Double-Click Branch', action: 'Checkout Local or Remote Branch', category: 'Graph' },
  { keys: 'Drag & Drop Branch', action: 'Merge or Rebase Branch onto Target', category: 'Graph' },
  { keys: 'Right-Click Commit', action: 'Commit Context Menu (Cherry-pick, Revert, Reset, Tag)', category: 'Graph' },
  { keys: 'Shift + Eye Icon', action: 'Hide Branch from Commit Graph', category: 'Graph' },
  { keys: 'Esc', action: 'Close Open Modal, Palette, or Settings', category: 'Navigation' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  initialTab,
  initialIntegrationSubTab = 'github',
  activeRepoName = 'Current Repo',
  isDesktop = false,
  defaultCloneDir,
  settings,
  onUpdateSettings,
  onResetSettings,
  onClonedRepo,
  onCloneNativeRepo,
  onNotify,
  onExit,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [settingsSearch, setSettingsSearch] = useState('');
  const [integrationSubTab, setIntegrationSubTab] = useState<GitProviderId | 'ai'>(
    initialIntegrationSubTab
  );
  const [runtimeInfo, setRuntimeInfo] = useState<DesktopRuntimeInfo | null>(null);

  // Integrations live state
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [aiBackends, setAiBackends] = useState<AiBackendStatus[]>([]);
  const [loadingIntegrations, setLoadingIntegrations] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState<GitProviderId | null>(null);
  const [integrationError, setIntegrationError] = useState<string | null>(null);
  const [patInput, setPatInput] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customApiFlavor, setCustomApiFlavor] = useState<
    'gitea' | 'forgejo' | 'gitlab-self' | 'github-enterprise'
  >('gitea');
  const [savingPat, setSavingPat] = useState(false);
  const [remoteRepos, setRemoteRepos] = useState<RemoteRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'private' | 'public'>('all');
  const [directSpec, setDirectSpec] = useState('');
  const [cloningSpec, setCloningSpec] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shortcutFilter, setShortcutFilter] = useState('');

  // SSH Key Manager & Remote Key Sync state
  const [generatedKey, setGeneratedKey] = useState<GeneratedSshKeypairResponse | null>(null);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [localDesktopKeys, setLocalDesktopKeys] = useState<NativeLocalSshKey[]>([]);
  const [sshUploadProvider, setSshUploadProvider] = useState<GitProviderId>('github');
  const [sshUploadTitle, setSshUploadTitle] = useState('Gitdrasil Workstation');
  const [sshUploadPubKey, setSshUploadPubKey] = useState('');
  const [uploadingSshKey, setUploadingSshKey] = useState(false);
  const [remoteSshKeys, setRemoteSshKeys] = useState<ProviderSshKeySummary[]>([]);
  const [loadingRemoteSshKeys, setLoadingRemoteSshKeys] = useState(false);
  const [sshStatusError, setSshStatusError] = useState<string | null>(null);
  const [newHostAlias, setNewHostAlias] = useState('');
  const [newHostName, setNewHostName] = useState('');
  const [newHostUser, setNewHostUser] = useState('git');
  const [newHostPort, setNewHostPort] = useState('22');
  const [newHostIdentity, setNewHostIdentity] = useState('~/.ssh/id_ed25519');
  const [testingHostId, setTestingHostId] = useState<string | null>(null);
  const [hostTestResults, setHostTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setIntegrationSubTab(initialIntegrationSubTab);
  }, [initialIntegrationSubTab]);

  useEffect(() => {
    getDesktopRuntimeInfo()
      .then((info) => {
        setRuntimeInfo(info);
        if (info.isTauri) {
          listNativeSshKeys()
            .then((keys) => {
              if (keys) setLocalDesktopKeys(keys);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const refreshIntegrations = useCallback(async () => {
    setLoadingIntegrations(true);
    try {
      const [auth, ai] = await Promise.all([fetchAuthStatus(), fetchAiBackends()]);
      setAuthStatus(auth);
      setAiBackends(ai);
    } catch (err) {
      setIntegrationError(err instanceof Error ? err.message : 'Unable to reach Gitdrasil backend.');
    } finally {
      setLoadingIntegrations(false);
    }
  }, []);

  useEffect(() => {
    refreshIntegrations();
  }, [refreshIntegrations]);

  const activeProviderInfo: ProviderStatusInfo | null =
    integrationSubTab !== 'ai'
      ? (authStatus?.providers.find((p) => p.id === integrationSubTab) ??
        FALLBACK_PROVIDERS[integrationSubTab])
      : null;

  const loadRepos = useCallback(async (provider: GitProviderId, q = '') => {
    setLoadingRepos(true);
    setIntegrationError(null);
    try {
      const list = await fetchProviderRepos(provider, q);
      setRemoteRepos(list);
    } catch (err) {
      setRemoteRepos([]);
      setIntegrationError(err instanceof Error ? err.message : 'Failed to load repositories.');
    } finally {
      setLoadingRepos(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'integrations' && activeProviderInfo?.connected) {
      loadRepos(activeProviderInfo.id, '');
    } else {
      setRemoteRepos([]);
    }
  }, [activeTab, activeProviderInfo?.id, activeProviderInfo?.connected, loadRepos]);

  // OAuth popup postMessage listener
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setIntegrationError(null);
        refreshIntegrations();
        onNotify(`Connected ${event.data.provider || 'Git service'} account.`);
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setIntegrationError(event.data.error || 'OAuth authentication failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [refreshIntegrations, onNotify]);

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  const handleConnectOAuth = async (provider: GitProviderId) => {
    setIntegrationError(null);
    setConnectingProvider(provider);
    try {
      const { url } = await fetchProviderOAuthUrl(provider);
      const popup = window.open(url, `gitdrasil_oauth_${provider}`, 'width=640,height=720');
      if (!popup) {
        setConnectingProvider(null);
        setIntegrationError('Popup blocked. Allow popups for this site and click Connect again.');
        return;
      }
      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        await refreshIntegrations();
      }, 500);
    } catch (err) {
      setConnectingProvider(null);
      setIntegrationError(err instanceof Error ? err.message : 'Unable to start OAuth sign-in.');
    }
  };

  const handleConnectPat = async (e: React.FormEvent, provider: GitProviderId) => {
    e.preventDefault();
    if (!patInput.trim()) return;
    setIntegrationError(null);
    setSavingPat(true);
    try {
      const session = await connectProviderWithToken(
        provider,
        patInput,
        provider === 'custom'
          ? { baseUrl: customBaseUrl, apiFlavor: customApiFlavor }
          : undefined
      );
      setPatInput('');
      await refreshIntegrations();
      onNotify(`Connected ${session.username} on ${FALLBACK_PROVIDERS[provider].label}.`);
    } catch (err) {
      setIntegrationError(
        err instanceof Error ? err.message : 'Unable to verify Personal Access Token.'
      );
    } finally {
      setSavingPat(false);
    }
  };

  const handleDisconnect = async (provider: GitProviderId) => {
    try {
      await disconnectProvider(provider);
      await refreshIntegrations();
      setRemoteRepos([]);
      onNotify(`Disconnected ${provider} account.`);
    } catch (err) {
      setIntegrationError(err instanceof Error ? err.message : 'Failed to disconnect.');
    }
  };

  const resolveCloneHttpsUrl = (
    provider: GitProviderId,
    spec: string,
    explicitUrl?: string
  ): string => {
    if (explicitUrl && /^https?:\/\//i.test(explicitUrl)) {
      return explicitUrl;
    }
    const cleaned = spec.trim();
    if (/^(https?:\/\/|ssh:\/\/|git@)/i.test(cleaned)) {
      return cleaned;
    }
    const bare = cleaned.replace(/^\/+/, '').replace(/\.git$/i, '');
    if (provider === 'github') return `https://github.com/${bare}.git`;
    if (provider === 'gitlab') return `https://gitlab.com/${bare}.git`;
    if (provider === 'bitbucket') return `https://bitbucket.org/${bare}.git`;
    const base = (activeProviderInfo?.baseUrl || customBaseUrl || '').replace(/\/+$/, '');
    return base ? `${base}/${bare}.git` : cleaned;
  };

  const handleClone = async (
    provider: GitProviderId,
    spec: string,
    explicitCloneUrl?: string
  ) => {
    const trimmed = spec.trim();
    if (!trimmed) return;
    setCloningSpec(trimmed);
    setIntegrationError(null);
    try {
      if ((isDesktop || runtimeInfo?.isTauri) && onCloneNativeRepo) {
        const rawUrl = resolveCloneHttpsUrl(provider, trimmed, explicitCloneUrl);
        const authedUrl = buildAuthenticatedCloneUrl(provider, rawUrl);
        const destBase = defaultCloneDir || settings.defaultCloneDir || '~/Projects';
        await onCloneNativeRepo(authedUrl, destBase);
        setDirectSpec('');
        onExit();
        return;
      }
      const payload = await cloneRemoteRepo(provider, trimmed);
      onClonedRepo(hydrateClonedRepo(payload));
      onNotify(
        `Cloned ${payload.isPrivate ? 'private' : 'public'} ${provider} repo '${payload.fullName}'`
      );
      setDirectSpec('');
      onExit();
    } catch (err) {
      setIntegrationError(err instanceof Error ? err.message : 'Clone failed.');
    } finally {
      setCloningSpec(null);
    }
  };

  const displayCallbackUrl =
    authStatus?.callbackUrl || `${window.location.origin}/auth/callback`;

  const filteredRemoteRepos = remoteRepos.filter((r) => {
    if (visibilityFilter === 'private' && !r.isPrivate) return false;
    if (visibilityFilter === 'public' && r.isPrivate) return false;
    const q = repoSearch.trim().toLowerCase();
    if (!q) return true;
    return r.fullName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
  });

  const sshGenCmd =
    settings.sshKeyType === 'ed25519'
      ? `ssh-keygen -t ed25519 -C "${settings.gitUserEmail || 'you@example.com'}" -f ${settings.sshKeyPath}`
      : `ssh-keygen -t rsa -b 4096 -C "${settings.gitUserEmail || 'you@example.com'}" -f ${settings.sshKeyPath}`;

  const connectedSshProviders = (authStatus?.providers ?? []).filter(
    (p) => p.connected && p.supportsSshKeyApi !== false
  );

  useEffect(() => {
    if (
      connectedSshProviders.length > 0 &&
      !connectedSshProviders.some((p) => p.id === sshUploadProvider)
    ) {
      setSshUploadProvider(connectedSshProviders[0].id);
    }
  }, [connectedSshProviders, sshUploadProvider]);

  const loadRemoteSshKeys = useCallback(async (provider: GitProviderId) => {
    setLoadingRemoteSshKeys(true);
    setSshStatusError(null);
    try {
      const keys = await fetchProviderSshKeys(provider);
      setRemoteSshKeys(keys);
    } catch (err) {
      setRemoteSshKeys([]);
      setSshStatusError(err instanceof Error ? err.message : 'Unable to fetch remote SSH keys.');
    } finally {
      setLoadingRemoteSshKeys(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'ssh' && connectedSshProviders.some((p) => p.id === sshUploadProvider)) {
      loadRemoteSshKeys(sshUploadProvider);
    } else {
      setRemoteSshKeys([]);
    }
  }, [activeTab, sshUploadProvider, authStatus, loadRemoteSshKeys]);

  const handleGenerateKeypair = async () => {
    setGeneratingKey(true);
    setSshStatusError(null);
    const comment = settings.gitUserEmail || 'gitdrasil@local';
    try {
      if (runtimeInfo?.isTauri) {
        const keyName =
          settings.sshKeyPath.split('/').pop()?.replace(/[^a-zA-Z0-9._-]/g, '') ||
          (settings.sshKeyType === 'ed25519' ? 'id_ed25519_gitdrasil' : 'id_rsa_gitdrasil');
        const created = await generateNativeSshKey(settings.sshKeyType, keyName, comment);
        if (created) {
          setSshUploadPubKey(created.publicKey);
          const refreshed = await listNativeSshKeys();
          if (refreshed) setLocalDesktopKeys(refreshed);
          onNotify(`Generated native SSH keypair at ${created.privateKeyPath}`);
          return;
        }
      }
      const pair = await requestGenerateSshKeypair(settings.sshKeyType, comment);
      setGeneratedKey(pair);
      setSshUploadPubKey(pair.publicKeyOpenSsh);
      onNotify(`Generated ${pair.algorithm.toUpperCase()} SSH keypair (${pair.fingerprintSha256}).`);
    } catch (err) {
      setSshStatusError(err instanceof Error ? err.message : 'SSH key generation failed.');
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleDownloadPrivateKey = () => {
    if (!generatedKey) return;
    const blob = new Blob([generatedKey.privateKeyPem], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = generatedKey.algorithm === 'ed25519' ? 'id_ed25519_gitdrasil.pem' : 'id_rsa_gitdrasil.pem';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Downloaded private key (chmod 600 before moving into ~/.ssh/).');
  };

  const handleUploadSshKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sshUploadPubKey.trim()) return;
    setUploadingSshKey(true);
    setSshStatusError(null);
    try {
      const created = await uploadProviderSshKey(
        sshUploadProvider,
        sshUploadTitle.trim() || 'Gitdrasil SSH Key',
        sshUploadPubKey.trim()
      );
      setRemoteSshKeys((prev) => [created, ...prev]);
      onNotify(`Uploaded SSH key "${created.title}" to ${sshUploadProvider}.`);
    } catch (err) {
      setSshStatusError(err instanceof Error ? err.message : 'Failed to upload SSH key.');
    } finally {
      setUploadingSshKey(false);
    }
  };

  const handleAddSshHost = (e: React.FormEvent) => {
    e.preventDefault();
    const hostName = newHostName.trim();
    const alias = newHostAlias.trim() || hostName;
    if (!hostName) return;
    const portNum = Math.min(65535, Math.max(1, Number.parseInt(newHostPort, 10) || 22));
    const entry: SshHostProfile = {
      id: `host-${Date.now()}`,
      alias,
      hostName,
      user: newHostUser.trim() || 'git',
      port: portNum,
      identityFile: newHostIdentity.trim() || settings.sshKeyPath,
    };
    onUpdateSettings({ sshHosts: [...settings.sshHosts, entry] });
    setNewHostAlias('');
    setNewHostName('');
    setNewHostUser('git');
    setNewHostPort('22');
    onNotify(`Added SSH host profile "${alias}".`);
  };

  const handleRemoveSshHost = (id: string) => {
    onUpdateSettings({ sshHosts: settings.sshHosts.filter((h) => h.id !== id) });
  };

  const handleTestSshHost = async (host: SshHostProfile) => {
    setTestingHostId(host.id);
    try {
      const res = await testNativeSshHost(host.hostName, host.user, host.port);
      if (res) {
        setHostTestResults((prev) => ({ ...prev, [host.id]: { ok: res.ok, message: res.message } }));
        onNotify(
          res.ok ? `SSH verified for ${host.hostName}.` : `SSH handshake failed for ${host.hostName}.`,
          res.ok
        );
      } else {
        const testCmd = `ssh -T -p ${host.port} ${host.user}@${host.hostName}`;
        copyText(`test-${host.id}`, testCmd);
        setHostTestResults((prev) => ({
          ...prev,
          [host.id]: {
            ok: true,
            message: `Copied "${testCmd}" — run locally or launch the Tauri desktop app for live testing.`,
          },
        }));
      }
    } catch (err) {
      setHostTestResults((prev) => ({
        ...prev,
        [host.id]: {
          ok: false,
          message: err instanceof Error ? err.message : 'SSH test error.',
        },
      }));
    } finally {
      setTestingHostId(null);
    }
  };

  const renderedSshConfig = settings.sshHosts
    .map(
      (h) =>
        `Host ${h.alias}\n  HostName ${h.hostName}\n  User ${h.user}\n  Port ${h.port}\n  IdentityFile ${h.identityFile}\n  IdentitiesOnly yes`
    )
    .join('\n\n');

  return (
    <div className="flex-1 flex min-h-0 overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* GitKraken-Style Left Preferences Navigation Rail */}
      <aside className="w-[248px] shrink-0 h-full flex flex-col bg-[var(--surface-sidebar)] border-r border-[var(--border-subtle)] select-none">
        <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
          <button
            type="button"
            onClick={onExit}
            className="w-full flex items-center gap-2 h-9 px-3 rounded-md text-xs font-semibold bg-white dark:bg-[#1F2535] border border-[#CBD5E1] dark:border-[#323C52] text-slate-800 dark:text-slate-100 hover:border-teal-500 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>Exit Preferences</span>
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={settingsSearch}
              onChange={(e) => {
                const q = e.target.value;
                setSettingsSearch(q);
                const lower = q.trim().toLowerCase();
                if (lower) {
                  const firstMatch = [...NAV_ITEMS, ...REPO_NAV_ITEMS].find(
                    (it) =>
                      it.label.toLowerCase().includes(lower) ||
                      it.keywords.toLowerCase().includes(lower)
                  );
                  if (firstMatch) setActiveTab(firstMatch.id);
                }
              }}
              placeholder="Search settings"
              aria-label="Search settings"
              className="w-full h-8 pl-8 pr-2.5 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-teal-500"
            />
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
          {(() => {
            const q = settingsSearch.trim().toLowerCase();
            const filteredGlobal = NAV_ITEMS.filter(
              (item) =>
                !q ||
                item.label.toLowerCase().includes(q) ||
                item.keywords.toLowerCase().includes(q)
            );
            const filteredRepo = REPO_NAV_ITEMS.filter(
              (item) =>
                !q ||
                item.label.toLowerCase().includes(q) ||
                item.keywords.toLowerCase().includes(q)
            );

            return (
              <>
                {filteredGlobal.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center gap-2.5 h-9 px-3 rounded-md text-xs font-medium transition-colors text-left ${
                        isActive
                          ? 'bg-teal-600/14 text-teal-700 dark:text-teal-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1E2434] hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <span className={isActive ? 'text-teal-600 dark:text-teal-400' : 'opacity-70'}>
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}

                {filteredRepo.length > 0 && (
                  <div className="pt-4 mt-3 border-t border-[var(--border-subtle)] space-y-0.5">
                    <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] truncate">
                      Repo: {activeRepoName}
                    </div>
                    {filteredRepo.map((item) => {
                      const isActive = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          className={`w-full flex items-center gap-2.5 h-9 px-3 rounded-md text-xs font-medium transition-colors text-left ${
                            isActive
                              ? 'bg-teal-600/14 text-teal-700 dark:text-teal-300 font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1E2434] hover:text-slate-900 dark:hover:text-slate-100'
                          }`}
                        >
                          <span className={isActive ? 'text-teal-600 dark:text-teal-400' : 'opacity-70'}>
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {filteredGlobal.length === 0 && filteredRepo.length === 0 && (
                  <div className="px-3 py-4 text-xs text-[var(--text-muted)]">
                    No settings match &ldquo;{settingsSearch}&rdquo;.
                  </div>
                )}
              </>
            );
          })()}
        </nav>

        <div className="p-3 border-t border-[#CBD5E1] dark:border-[#262D3D] space-y-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
            <span>Runtime</span>
            <span className="font-mono text-slate-700 dark:text-slate-300">
              {runtimeInfo?.isTauri ? `Tauri (${runtimeInfo.platform})` : 'Web Preview'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onResetSettings();
              onNotify('Preferences restored to defaults.');
            }}
            className="w-full flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#2E364A] text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/40 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </aside>

      {/* Main Preferences Content Viewport */}
      <div className="flex-1 overflow-y-auto px-8 py-7">
        <div className="max-w-3xl mx-auto space-y-8">
          {/* ---------------- 1. GENERAL ---------------- */}
          {activeTab === 'general' && (
            <>
              <SectionTitle
                title="General"
                subtitle="Workspace defaults, external tools, and background fetch cadence."
              />

              <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C]">
                <SettingRow
                  label="Default Branch Name"
                  description="Branch name initialized when creating a new local repository."
                >
                  <input
                    type="text"
                    value={settings.defaultBranchName}
                    onChange={(e) =>
                      onUpdateSettings({ defaultBranchName: e.target.value.trim() || 'main' })
                    }
                    className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>

                <SettingRow
                  label="Auto-Fetch Interval"
                  description="Periodically fetch remote branch updates in the background."
                >
                  <select
                    value={settings.autoFetchMinutes}
                    onChange={(e) =>
                      onUpdateSettings({
                        autoFetchMinutes: Number(e.target.value) as UserSettings['autoFetchMinutes'],
                      })
                    }
                    className="w-44 h-8 px-2.5 text-xs rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                  >
                    <option value={0}>Manual only</option>
                    <option value={1}>Every 1 minute</option>
                    <option value={5}>Every 5 minutes</option>
                    <option value={15}>Every 15 minutes</option>
                  </select>
                </SettingRow>

                <SettingRow
                  label="Default Clone Directory"
                  description="Target folder used by the Tauri desktop app when cloning remote repositories."
                >
                  <input
                    type="text"
                    value={settings.defaultCloneDir}
                    onChange={(e) => onUpdateSettings({ defaultCloneDir: e.target.value })}
                    className="w-60 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>

                <SettingRow
                  label="External Code Editor"
                  description="Editor launched from repository actions on desktop builds."
                >
                  <select
                    value={settings.externalEditor}
                    onChange={(e) =>
                      onUpdateSettings({
                        externalEditor: e.target.value as UserSettings['externalEditor'],
                      })
                    }
                    className="w-44 h-8 px-2.5 text-xs rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                  >
                    <option value="vscode">Visual Studio Code</option>
                    <option value="cursor">Cursor</option>
                    <option value="zed">Zed</option>
                    <option value="neovim">Neovim</option>
                    <option value="jetbrains">JetBrains IDE</option>
                  </select>
                </SettingRow>

                <SettingRow
                  label="Keep Submodules Up to Date"
                  description="Automatically update initialized Git submodules after checkout, pull, or merge."
                >
                  <ToggleSwitch
                    checked={settings.keepSubmodulesUpToDate}
                    onChange={(v) => onUpdateSettings({ keepSubmodulesUpToDate: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Remember Open Repository Tabs"
                  description="Restore open repository tabs when reopening Gitdrasil."
                >
                  <ToggleSwitch
                    checked={settings.rememberTabs}
                    onChange={(v) => onUpdateSettings({ rememberTabs: v })}
                  />
                </SettingRow>

                <SettingRow
                  label='Delete ".orig" Files After Merging'
                  description="Clean up temporary backup files left behind by external merge tools."
                >
                  <ToggleSwitch
                    checked={settings.deleteOrigFilesAfterMerge}
                    onChange={(v) => onUpdateSettings({ deleteOrigFilesAfterMerge: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Proactive Conflict Detection"
                  description="Warn in the Working Directory panel when edited files also changed on main."
                >
                  <ToggleSwitch
                    checked={settings.proactiveConflictDetection}
                    onChange={(v) => onUpdateSettings({ proactiveConflictDetection: v })}
                  />
                </SettingRow>
              </div>
            </>
          )}

          {/* ---------------- REPO-SPECIFIC PREFERENCES ---------------- */}
          {activeTab === 'repo-config' && (
            <>
              <SectionTitle
                title={`Repository Preferences — ${activeRepoName}`}
                subtitle="Per-repository encoding, Gitflow prefixes, Git LFS, and conflict prevention."
              />

              <div className="divide-y divide-[var(--border-subtle)]">
                <SettingRow
                  label="File Encoding"
                  description="Character encoding used when displaying diffs and repository snapshots."
                >
                  <select
                    value={settings.repoEncoding}
                    onChange={(e) =>
                      onUpdateSettings({
                        repoEncoding: e.target.value as UserSettings['repoEncoding'],
                      })
                    }
                    className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    <option value="utf-8">UTF-8 (Recommended)</option>
                    <option value="utf-16le">UTF-16 LE</option>
                    <option value="iso-8859-1">ISO-8859-1 (Latin-1)</option>
                  </select>
                </SettingRow>

                <SettingRow
                  label="Enable Gitflow Conventions"
                  description="Group feature and release branches using structured Gitflow prefixes."
                >
                  <ToggleSwitch
                    checked={settings.gitflowEnabled}
                    onChange={(v) => onUpdateSettings({ gitflowEnabled: v })}
                  />
                </SettingRow>

                {settings.gitflowEnabled && (
                  <>
                    <SettingRow
                      label="Feature Branch Prefix"
                      description="Prefix applied when starting a new feature branch."
                    >
                      <input
                        type="text"
                        value={settings.gitflowFeaturePrefix}
                        onChange={(e) =>
                          onUpdateSettings({ gitflowFeaturePrefix: e.target.value || 'feature/' })
                        }
                        className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                      />
                    </SettingRow>

                    <SettingRow
                      label="Release Branch Prefix"
                      description="Prefix applied for release stabilization branches."
                    >
                      <input
                        type="text"
                        value={settings.gitflowReleasePrefix}
                        onChange={(e) =>
                          onUpdateSettings({ gitflowReleasePrefix: e.target.value || 'release/' })
                        }
                        className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                      />
                    </SettingRow>
                  </>
                )}

                <SettingRow
                  label="Git LFS Auto-Track Large Binaries"
                  description="Prompt to track files larger than 10 MB with Git Large File Storage."
                >
                  <ToggleSwitch
                    checked={settings.lfsAutoTrack}
                    onChange={(v) => onUpdateSettings({ lfsAutoTrack: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Conflict Prevention with Target Branch"
                  description="Continuously compare working tree edits against main to surface overlapping changes early."
                >
                  <ToggleSwitch
                    checked={settings.proactiveConflictDetection}
                    onChange={(v) => onUpdateSettings({ proactiveConflictDetection: v })}
                  />
                </SettingRow>
              </div>
            </>
          )}

          {/* ---------------- 2. UI CUSTOMIZATION ---------------- */}
          {activeTab === 'ui' && (
            <>
              <SectionTitle
                title="Appearance & UI Customization"
                subtitle="Customize Dark and Light color palettes, switch or load style templates, and tune graph & diff layout."
              />

              <ThemeStudio
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onNotify={onNotify}
              />

              <div className="pt-2 space-y-1">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Graph &amp; Diff Layout
                </h3>
                <div className="divide-y divide-[var(--border-subtle)]">

                <SettingRow
                  label="Commit Graph Row Density"
                  description="Controls vertical spacing of each commit node row in the DAG."
                >
                  <SegmentedChoice
                    value={String(settings.graphRowHeight)}
                    options={[
                      { value: '34', label: 'Compact' },
                      { value: '38', label: 'Standard' },
                      { value: '44', label: 'Comfortable' },
                    ]}
                    onChange={(v) =>
                      onUpdateSettings({
                        graphRowHeight: Number(v) as UserSettings['graphRowHeight'],
                      })
                    }
                  />
                </SettingRow>

                <SettingRow
                  label="Show Author Column"
                  description="Display commit author initials and names in the commit graph table."
                >
                  <ToggleSwitch
                    checked={settings.showAuthorColumn}
                    onChange={(v) => onUpdateSettings({ showAuthorColumn: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Timestamp Format"
                  description="Format commit dates as relative offsets (2h ago) or ISO dates."
                >
                  <SegmentedChoice
                    value={settings.dateFormat}
                    options={[
                      { value: 'relative', label: 'Relative' },
                      { value: 'iso', label: 'ISO Date' },
                    ]}
                    onChange={(v) => onUpdateSettings({ dateFormat: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Default Diff View"
                  description="Preferred layout when opening a file diff from WIP or a commit."
                >
                  <SegmentedChoice
                    value={settings.defaultDiffMode}
                    options={[
                      { value: 'unified', label: 'Unified' },
                      { value: 'split', label: 'Split' },
                    ]}
                    onChange={(v) => onUpdateSettings({ defaultDiffMode: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Diff Code Font Size"
                  description="Monospace font size inside the diff viewer and 3-way merge editor."
                >
                  <SegmentedChoice
                    value={String(settings.diffFontSize)}
                    options={[
                      { value: '12', label: '12px' },
                      { value: '13', label: '13px' },
                      { value: '14', label: '14px' },
                    ]}
                    onChange={(v) =>
                      onUpdateSettings({
                        diffFontSize: Number(v) as UserSettings['diffFontSize'],
                      })
                    }
                  />
                </SettingRow>

                <SettingRow
                  label="Show Common Ancestor in 3-Way Merge"
                  description="Include the middle Base (merge-base) pane when opening conflict resolution."
                >
                  <ToggleSwitch
                    checked={settings.showBaseInThreeWay}
                    onChange={(v) => onUpdateSettings({ showBaseInThreeWay: v })}
                  />
                </SettingRow>
                </div>
              </div>
            </>
          )}

          {/* ---------------- 3. GIT CONFIG (PROFILES) ---------------- */}
          {activeTab === 'git-config' && (
            <>
              <SectionTitle
                title="Git Config &amp; Profile"
                subtitle="Author identity and merge/pull behaviors applied to new commits across repositories."
              />

              <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C]">
                <SettingRow
                  label="Author Name (user.name)"
                  description="Recorded on every commit you create in Gitdrasil."
                >
                  <input
                    type="text"
                    value={settings.gitUserName}
                    onChange={(e) => onUpdateSettings({ gitUserName: e.target.value })}
                    className="w-60 h-8 px-2.5 text-xs rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>

                <SettingRow
                  label="Author Email (user.email)"
                  description="Email address attached to commit author metadata."
                >
                  <input
                    type="email"
                    value={settings.gitUserEmail}
                    onChange={(e) => onUpdateSettings({ gitUserEmail: e.target.value })}
                    className="w-60 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>

                <SettingRow
                  label="Default Pull Behavior"
                  description="How Gitdrasil reconciles diverged branches when clicking Pull."
                >
                  <SegmentedChoice
                    value={settings.pullStrategy}
                    options={[
                      { value: 'merge', label: 'Merge' },
                      { value: 'rebase', label: 'Rebase' },
                      { value: 'ff-only', label: 'FF Only' },
                    ]}
                    onChange={(v) => onUpdateSettings({ pullStrategy: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Prune Deleted Remote Refs on Fetch"
                  description="Automatically clean up stale remote-tracking branches removed on origin."
                >
                  <ToggleSwitch
                    checked={settings.pruneOnFetch}
                    onChange={(v) => onUpdateSettings({ pruneOnFetch: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Sign Commits with GPG (commit.gpgsign)"
                  description="Attach cryptographic verification signatures when running in native desktop mode."
                >
                  <ToggleSwitch
                    checked={settings.gpgSignCommits}
                    onChange={(v) => onUpdateSettings({ gpgSignCommits: v })}
                  />
                </SettingRow>
              </div>
            </>
          )}

          {/* ---------------- 4. INTEGRATIONS (GITHUB, GITLAB, BITBUCKET, AI, ENV VARS) ---------------- */}
          {activeTab === 'integrations' && (
            <>
              <div className="flex items-start justify-between gap-4">
                <SectionTitle
                  title="Integrations"
                  subtitle="Connect GitHub, GitLab, Atlassian Bitbucket, or any self-hosted OAuth 2.0 + Git server (Gitea, Forgejo, GitLab Self-Managed, GitHub Enterprise), plus AI commit & merge advice."
                />
                <button
                  type="button"
                  onClick={refreshIntegrations}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingIntegrations ? 'animate-spin' : ''}`} />
                  <span>Refresh Status</span>
                </button>
              </div>

              {/* Integration Sub-Tab Switcher */}
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#E2E8F0]/70 dark:bg-[#191E2A] border border-[#CBD5E1] dark:border-[#2A3245] w-fit">
                {(
                  [
                    { id: 'github', label: 'GitHub' },
                    { id: 'gitlab', label: 'GitLab' },
                    { id: 'bitbucket', label: 'Bitbucket' },
                    { id: 'custom', label: 'Self-Hosted / OAuth2' },
                    { id: 'ai', label: 'AI Assistant' },
                  ] as const
                ).map((tab) => {
                  const pInfo =
                    tab.id !== 'ai'
                      ? authStatus?.providers.find((p) => p.id === tab.id)
                      : null;
                  const active = integrationSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setIntegrationSubTab(tab.id);
                        setIntegrationError(null);
                        setDirectSpec('');
                        setPatInput('');
                        setRepoSearch('');
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#262E42] text-slate-900 dark:text-slate-50 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {tab.id === 'custom' && <Server className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                      {tab.id === 'ai' && <Bot className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />}
                      <span>{tab.label}</span>
                      {pInfo?.connected && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                    </button>
                  );
                })}
              </div>

              {/* Sub-tab Body */}
              {integrationSubTab === 'ai' ? (
                <div className="space-y-6">
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      AI Provider Backend (Server-Proxied)
                    </div>
                    <div className="space-y-2">
                      {aiBackends.map((b) => {
                        const selected = settings.aiBackend === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            disabled={!b.configured}
                            onClick={() => {
                              onUpdateSettings({ aiBackend: b.id });
                              onNotify(`AI backend switched to ${b.label}.`);
                            }}
                            className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-lg border text-left transition-colors ${
                              selected
                                ? 'border-teal-500 bg-teal-500/8'
                                : b.configured
                                  ? 'border-[#CBD5E1] dark:border-[#2E364A] bg-white dark:bg-[#191D28] hover:border-teal-500/50'
                                  : 'border-[#E2E8F0] dark:border-[#242B3C] opacity-60 cursor-not-allowed'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                                <span>{b.label}</span>
                                <span className="font-mono text-[11px] font-normal text-slate-500">
                                  {b.model}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {b.configured
                                  ? `Ready on server (${b.envVar} detected). Used for AI Fill commits and 3-Way Merge Advisor.`
                                  : `Add ${b.envVar} in Settings > Secrets (web) or ~/.config/gitdrasil/.env (desktop) to enable.`}
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                selected
                                  ? 'text-teal-600 dark:text-teal-400'
                                  : b.configured
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-400'
                              }`}
                            >
                              {selected ? 'Active' : b.configured ? 'Available' : 'Unconfigured'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5 pt-4 border-t border-[#E2E8F0] dark:border-[#242B3C]">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      AI Commit Message Style
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { id: 'conventional', title: 'Conventional', desc: 'feat(scope): summary + bullets' },
                          { id: 'concise', title: 'Concise', desc: 'Crisp single-line summary' },
                          { id: 'detailed', title: 'Detailed', desc: 'Summary + full technical context' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ commitStyle: opt.id })}
                          className={`p-3 rounded-lg border text-left transition-colors ${
                            settings.commitStyle === opt.id
                              ? 'border-teal-500 bg-teal-500/10 text-slate-900 dark:text-slate-100'
                              : 'border-[#CBD5E1] dark:border-[#2E364A] bg-white dark:bg-[#191D28] text-slate-700 dark:text-slate-300 hover:border-teal-500/50'
                          }`}
                        >
                          <div className="text-xs font-semibold">{opt.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {opt.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                activeProviderInfo && (
                  <div className="space-y-5">
                    {/* Account Connection Panel (Direct PAT + Optional Server OAuth) */}
                    <div className="p-4 rounded-lg border border-[#CBD5E1] dark:border-[#2E364A] bg-white dark:bg-[#191D28] space-y-3.5">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                            <span>{activeProviderInfo.label} Account</span>
                            {activeProviderInfo.connected && (
                              <span className="text-[10.5px] font-mono font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                {activeProviderInfo.authMode === 'pat' ? 'Access Token' : 'OAuth 2.0'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {activeProviderInfo.connected && activeProviderInfo.user
                              ? `Connected as ${activeProviderInfo.user.name} (@${activeProviderInfo.user.username}) · Private & public access active`
                              : `Connect directly with a Personal Access Token to browse, clone private repositories, and manage SSH keys.`}
                          </p>
                        </div>

                        {activeProviderInfo.connected ? (
                          <button
                            type="button"
                            onClick={() => handleDisconnect(activeProviderInfo.id)}
                            className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/12 whitespace-nowrap shrink-0"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Disconnect</span>
                          </button>
                        ) : activeProviderInfo.configured ? (
                          <button
                            type="button"
                            disabled={connectingProvider === activeProviderInfo.id}
                            onClick={() => handleConnectOAuth(activeProviderInfo.id)}
                            className="flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 bg-teal-600 hover:bg-teal-700 text-white"
                          >
                            {connectingProvider === activeProviderInfo.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {connectingProvider === activeProviderInfo.id
                                ? 'Authorizing...'
                                : `OAuth Sign-In`}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveTab('ssh')}
                            className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500 transition-colors whitespace-nowrap shrink-0"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                            <span>Manage SSH Keys</span>
                          </button>
                        )}
                      </div>

                      {/* Direct Personal Access Token Sign-In (works everywhere including standalone desktop) */}
                      {!activeProviderInfo.connected && (
                        <form
                          onSubmit={(e) => handleConnectPat(e, activeProviderInfo.id)}
                          className="pt-3 border-t border-[#E2E8F0] dark:border-[#242B3C] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor={`pat-input-${activeProviderInfo.id}`}
                              className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                            >
                              Connect with Personal Access Token
                            </label>
                            <a
                              href={PROVIDER_TOKEN_HELP[activeProviderInfo.id].url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] font-medium text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-1"
                            >
                              <span>{PROVIDER_TOKEN_HELP[activeProviderInfo.id].linkLabel}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>

                          {activeProviderInfo.id === 'custom' && (
                            <div className="grid grid-cols-1 sm:grid-cols-[1fr_170px] gap-2">
                              <input
                                type="url"
                                value={customBaseUrl}
                                onChange={(e) => setCustomBaseUrl(e.target.value)}
                                placeholder="https://codeberg.org or https://git.company.com"
                                className="h-9 px-3 text-xs font-mono rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                              />
                              <select
                                value={customApiFlavor}
                                onChange={(e) =>
                                  setCustomApiFlavor(
                                    e.target.value as
                                      | 'gitea'
                                      | 'forgejo'
                                      | 'gitlab-self'
                                      | 'github-enterprise'
                                  )
                                }
                                className="h-9 px-2.5 text-xs rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100"
                              >
                                <option value="gitea">Gitea API</option>
                                <option value="forgejo">Forgejo / Codeberg</option>
                                <option value="gitlab-self">GitLab Self-Managed</option>
                                <option value="github-enterprise">GitHub Enterprise</option>
                              </select>
                            </div>
                          )}

                          <div className="flex items-center gap-2">
                            <input
                              id={`pat-input-${activeProviderInfo.id}`}
                              type="password"
                              autoComplete="off"
                              value={patInput}
                              onChange={(e) => setPatInput(e.target.value)}
                              placeholder={PROVIDER_TOKEN_HELP[activeProviderInfo.id].placeholder}
                              className="flex-1 h-9 px-3 text-xs font-mono rounded-md bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                            />
                            <button
                              type="submit"
                              disabled={!patInput.trim() || savingPat}
                              className="flex items-center gap-1.5 h-9 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white whitespace-nowrap shrink-0"
                            >
                              {savingPat ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Lock className="w-3.5 h-3.5" />
                              )}
                              <span>{savingPat ? 'Verifying...' : `Connect ${activeProviderInfo.label}`}</span>
                            </button>
                          </div>

                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                            {PROVIDER_TOKEN_HELP[activeProviderInfo.id].hint}
                          </p>
                        </form>
                      )}

                      {activeProviderInfo.id === 'custom' && activeProviderInfo.connected && (
                        <div className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#242B3C] grid grid-cols-2 gap-2 text-[11px]">
                          <div className="p-2.5 rounded bg-[#F8FAFC] dark:bg-[#13161E] border border-[#E2E8F0] dark:border-[#242B3C]">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              Active Server Target
                            </div>
                            <div className="font-mono text-slate-600 dark:text-slate-300 mt-1 truncate">
                              {activeProviderInfo.baseUrl || 'Configured'}
                            </div>
                          </div>
                          <div className="p-2.5 rounded bg-[#F8FAFC] dark:bg-[#13161E] border border-[#E2E8F0] dark:border-[#242B3C]">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              API Flavor
                            </div>
                            <div className="font-mono text-slate-600 dark:text-slate-300 mt-1">
                              {activeProviderInfo.apiFlavor || 'gitea'}
                            </div>
                          </div>
                        </div>
                      )}

                      {!activeProviderInfo.connected && (
                        <details className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#242B3C] text-[11.5px] text-slate-600 dark:text-slate-400 group">
                          <summary className="cursor-pointer select-none list-none flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200">
                            <span>
                              Advanced: Self-hosted OAuth App setup
                              {activeProviderInfo.configured ? ' (Configured)' : ''}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 group-open:hidden">
                              Show
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 hidden group-open:inline">
                              Hide
                            </span>
                          </summary>
                          <div className="mt-2.5 space-y-2.5">
                            <p className="leading-relaxed">
                              Only needed if you host your own Gitdrasil web server and want browser OAuth sign-in.
                              Register an OAuth App in the{' '}
                              <a
                                href={activeProviderInfo.developerPortalUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5"
                              >
                                {activeProviderInfo.label} Developer Portal
                                <ExternalLink className="w-3 h-3" />
                              </a>{' '}
                              and provide{' '}
                              <code className="font-mono text-[11px]">{activeProviderInfo.clientIdEnv}</code> +{' '}
                              <code className="font-mono text-[11px]">{activeProviderInfo.clientSecretEnv}</code>
                              {activeProviderInfo.id === 'custom' && (
                                <>
                                  {' '}
                                  + <code className="font-mono text-[11px]">CUSTOM_GIT_BASE_URL</code>
                                </>
                              )}{' '}
                              in your server environment.
                            </p>
                            <div className="flex items-center gap-2">
                              <span className="text-slate-500 shrink-0">Callback URL:</span>
                              <code className="flex-1 px-2 py-1 rounded bg-[#F8FAFC] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#2C3549] font-mono text-[11px] truncate">
                                {displayCallbackUrl}
                              </code>
                              <button
                                type="button"
                                onClick={() => copyText('cb', displayCallbackUrl)}
                                className="px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#2C3549] hover:bg-slate-200 dark:hover:bg-[#242C3E] text-slate-600 dark:text-slate-300 shrink-0"
                                title="Copy callback URL"
                              >
                                {copiedId === 'cb' ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </details>
                      )}
                    </div>

                    {/* Direct Clone Input */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleClone(activeProviderInfo.id, directSpec);
                      }}
                      className="space-y-2"
                    >
                      <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {activeProviderInfo.id === 'custom'
                          ? 'Clone Any Standard Git HTTPS Repository (Codeberg, Gitea, Forgejo, Self-Hosted)'
                          : `Clone ${activeProviderInfo.label} Repository (Public${activeProviderInfo.connected ? ' or Private' : ' — immediate'})`}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={directSpec}
                          onChange={(e) => setDirectSpec(e.target.value)}
                          placeholder={
                            activeProviderInfo.id === 'github'
                              ? 'owner/repo or https://github.com/owner/repo'
                              : activeProviderInfo.id === 'gitlab'
                                ? 'group/project or https://gitlab.com/group/project'
                                : activeProviderInfo.id === 'bitbucket'
                                  ? 'workspace/repo or https://bitbucket.org/workspace/repo'
                                  : 'https://codeberg.org/owner/repo.git or owner/repo on your host'
                          }
                          className="flex-1 h-9 px-3 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                        />
                        <button
                          type="submit"
                          disabled={!directSpec.trim() || cloningSpec !== null}
                          className="flex items-center gap-1.5 h-9 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white whitespace-nowrap shrink-0"
                        >
                          {cloningSpec === directSpec.trim() && directSpec.trim() ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>Clone</span>
                        </button>
                      </div>
                    </form>

                    {integrationError && (
                      <div
                        role="alert"
                        className="p-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300"
                      >
                        {integrationError}
                      </div>
                    )}

                    {/* Connected Account Repo Browser */}
                    {activeProviderInfo.connected && (
                      <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0] dark:border-[#242B3C]">
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={repoSearch}
                              onChange={(e) => setRepoSearch(e.target.value)}
                              placeholder="Search your public & private repos..."
                              className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                            />
                          </div>
                          <SegmentedChoice
                            value={visibilityFilter}
                            options={[
                              { value: 'all', label: 'All' },
                              { value: 'private', label: 'Private' },
                              { value: 'public', label: 'Public' },
                            ]}
                            onChange={(v) => setVisibilityFilter(v)}
                          />
                        </div>

                        {loadingRepos ? (
                          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Fetching repositories...</span>
                          </div>
                        ) : (
                          <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C] border border-[#CBD5E1] dark:border-[#2A3245] rounded-lg overflow-hidden">
                            {filteredRemoteRepos.map((r) => (
                              <div
                                key={r.id}
                                className="flex items-center justify-between gap-3 px-3 py-2.5 bg-white dark:bg-[#191D28]"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 text-xs">
                                    {r.isPrivate ? (
                                      <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                    ) : (
                                      <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    )}
                                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {r.fullName}
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      · {r.isPrivate ? 'Private' : 'Public'}
                                    </span>
                                  </div>
                                  {r.description && (
                                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {r.description}
                                    </p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={cloningSpec !== null}
                                  onClick={() => handleClone(activeProviderInfo.id, r.fullName, r.cloneUrl)}
                                  className="px-2.5 py-1 rounded text-xs font-medium bg-teal-600/14 text-teal-700 dark:text-teal-300 hover:bg-teal-600 hover:text-white transition-colors shrink-0"
                                >
                                  {isDesktop || runtimeInfo?.isTauri ? 'Clone' : 'Open'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              )}
            </>
          )}

          {/* ---------------- 5. SSH & SIGNING ---------------- */}
          {activeTab === 'ssh' && (
            <>
              <SectionTitle
                title="SSH Keys, Hosts &amp; GPG Signing"
                subtitle="Generate Ed25519/RSA keypairs, sync public keys directly to GitHub/GitLab/Bitbucket/Self-Hosted servers, and manage per-host ~/.ssh/config identities."
              />

              <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C]">
                <SettingRow
                  label="Use Local SSH Agent"
                  description="Delegate passphrase unlocking to ssh-agent / macOS Keychain / Windows OpenSSH."
                >
                  <ToggleSwitch
                    checked={settings.useLocalSshAgent}
                    onChange={(v) => onUpdateSettings({ useLocalSshAgent: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="SSH Key Algorithm"
                  description="Ed25519 is recommended by GitHub, GitLab, Bitbucket, Gitea, and Forgejo."
                >
                  <SegmentedChoice
                    value={settings.sshKeyType}
                    options={[
                      { value: 'ed25519', label: 'Ed25519' },
                      { value: 'rsa', label: 'RSA 4096' },
                    ]}
                    onChange={(v) =>
                      onUpdateSettings({
                        sshKeyType: v,
                        sshKeyPath: v === 'ed25519' ? '~/.ssh/id_ed25519' : '~/.ssh/id_rsa',
                      })
                    }
                  />
                </SettingRow>

                <SettingRow
                  label="Default Private Key Path"
                  description="Location of your primary SSH private key on your workstation."
                >
                  <input
                    type="text"
                    value={settings.sshKeyPath}
                    onChange={(e) => onUpdateSettings({ sshKeyPath: e.target.value })}
                    className="w-60 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>

                <SettingRow
                  label="GPG Signing Key ID"
                  description="Optional GPG key fingerprint for verified commits."
                >
                  <input
                    type="text"
                    value={settings.gpgKeyId}
                    onChange={(e) => onUpdateSettings({ gpgKeyId: e.target.value })}
                    placeholder="e.g. 3AA5C34371567BD2"
                    className="w-60 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                  />
                </SettingRow>
              </div>

              {/* 1. Interactive Cryptographic SSH Keypair Generator */}
              <div className="p-4 rounded-lg border border-[#CBD5E1] dark:border-[#2A3245] bg-white dark:bg-[#191D28] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Generate New {settings.sshKeyType.toUpperCase()} SSH Keypair</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {runtimeInfo?.isTauri
                        ? 'Writes directly to ~/.ssh/ via ssh-keygen with strict local file permissions.'
                        : 'Generates a real keypair in memory (never stored on server) — copy the public key and download your private key.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={generatingKey}
                    onClick={handleGenerateKeypair}
                    className="flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white whitespace-nowrap shrink-0"
                  >
                    {generatingKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    <span>{generatingKey ? 'Generating...' : 'Generate Keypair'}</span>
                  </button>
                </div>

                {generatedKey && (
                  <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#242B3C] space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        {generatedKey.fingerprintSha256}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyText('gen-pub', generatedKey.publicKeyOpenSsh)}
                          className="flex items-center gap-1 px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500"
                        >
                          {copiedId === 'gen-pub' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>Copy Public Key</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDownloadPrivateKey}
                          className="flex items-center gap-1 px-2 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Private Key</span>
                        </button>
                      </div>
                    </div>
                    <pre className="p-2.5 rounded bg-[#F8FAFC] dark:bg-[#11141C] font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                      {generatedKey.publicKeyOpenSsh}
                    </pre>
                  </div>
                )}

                {localDesktopKeys.length > 0 && (
                  <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#242B3C] space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Detected Local Keys in ~/.ssh/
                    </div>
                    <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C] border border-[#CBD5E1] dark:border-[#2A3245] rounded-md overflow-hidden">
                      {localDesktopKeys.map((k) => (
                        <div
                          key={k.publicKeyPath}
                          className="px-3 py-2 flex items-center justify-between gap-3 text-xs bg-[#F8FAFC] dark:bg-[#141822]"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {k.name} <span className="font-normal text-slate-500">({k.keyType})</span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{k.comment || k.publicKeyPath}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSshUploadPubKey(k.publicKey);
                              copyText(`loc-${k.name}`, k.publicKey);
                            }}
                            className="px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#323C52] text-[11px] text-teal-600 dark:text-teal-400 hover:border-teal-500 shrink-0"
                          >
                            Use &amp; Copy
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#242B3C]">
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <span className="text-slate-500 dark:text-slate-400">Terminal CLI equivalent</span>
                    <button
                      type="button"
                      onClick={() => copyText('ssh-cmd', sshGenCmd)}
                      className="flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      {copiedId === 'ssh-cmd' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedId === 'ssh-cmd' ? 'Copied' : 'Copy CLI'}</span>
                    </button>
                  </div>
                  <pre className="p-2 rounded bg-[#F8FAFC] dark:bg-[#11141C] font-mono text-[11px] text-slate-600 dark:text-slate-400 overflow-x-auto">
                    {sshGenCmd}
                  </pre>
                </div>
              </div>

              {/* 2. Upload / Sync SSH Public Key Directly to Connected Providers */}
              <div className="p-4 rounded-lg border border-[#CBD5E1] dark:border-[#2A3245] bg-white dark:bg-[#191D28] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Upload SSH Public Key to Connected Git Provider</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Push your OpenSSH public key straight into GitHub, GitLab, Bitbucket, or your self-hosted Gitea/Forgejo/Enterprise account via OAuth.
                    </p>
                  </div>
                </div>

                {connectedSshProviders.length === 0 ? (
                  <div className="p-3 rounded bg-[#F8FAFC] dark:bg-[#13161E] border border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <span>Connect GitHub, GitLab, Bitbucket, or a Self-Hosted OAuth server in Integrations first to sync SSH keys automatically.</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('integrations')}
                      className="px-2.5 py-1 rounded bg-teal-600/14 text-teal-700 dark:text-teal-300 font-medium whitespace-nowrap shrink-0 hover:bg-teal-600 hover:text-white transition-colors"
                    >
                      Open Integrations
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleUploadSshKey} className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Target Connected Provider
                        </label>
                        <select
                          value={sshUploadProvider}
                          onChange={(e) => setSshUploadProvider(e.target.value as GitProviderId)}
                          className="w-full h-8 px-2.5 text-xs rounded-md bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                        >
                          {connectedSshProviders.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label} (@{p.user?.username})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Key Title
                        </label>
                        <input
                          type="text"
                          value={sshUploadTitle}
                          onChange={(e) => setSshUploadTitle(e.target.value)}
                          placeholder="Gitdrasil Laptop"
                          className="w-full h-8 px-2.5 text-xs rounded-md bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        OpenSSH Public Key (.pub)
                      </label>
                      <textarea
                        rows={2}
                        value={sshUploadPubKey}
                        onChange={(e) => setSshUploadPubKey(e.target.value)}
                        placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... you@example.com"
                        className="w-full p-2 text-[11.5px] font-mono rounded-md bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        {loadingRemoteSshKeys
                          ? 'Loading remote keys...'
                          : `${remoteSshKeys.length} SSH key${remoteSshKeys.length === 1 ? '' : 's'} currently registered on ${sshUploadProvider}`}
                      </span>
                      <button
                        type="submit"
                        disabled={!sshUploadPubKey.trim() || uploadingSshKey}
                        className="flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white"
                      >
                        {uploadingSshKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>Add Key to Provider</span>
                      </button>
                    </div>

                    {remoteSshKeys.length > 0 && (
                      <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C] border border-[#CBD5E1] dark:border-[#2A3245] rounded-md overflow-hidden mt-2">
                        {remoteSshKeys.slice(0, 6).map((rk) => (
                          <div
                            key={rk.id}
                            className="px-3 py-2 flex items-center justify-between gap-3 text-xs bg-[#F8FAFC] dark:bg-[#141822]"
                          >
                            <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                              {rk.title}
                            </span>
                            <code className="font-mono text-[11px] text-slate-500 truncate max-w-[260px]">
                              {rk.fingerprint || rk.keyPreview}
                            </code>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                )}

                {sshStatusError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-md bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300"
                  >
                    {sshStatusError}
                  </div>
                )}
              </div>

              {/* 3. Multi-Host SSH Config Builder (~/.ssh/config) */}
              <div className="p-4 rounded-lg border border-[#CBD5E1] dark:border-[#2A3245] bg-white dark:bg-[#191D28] space-y-4">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>SSH Host Profiles (GitHub, GitLab, Bitbucket &amp; Any Self-Hosted Git/SSH)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Map each Git host (including custom SSH ports and separate work/personal keys) into a clean <span className="font-mono">~/.ssh/config</span>.
                  </p>
                </div>

                <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C] border border-[#CBD5E1] dark:border-[#2A3245] rounded-md overflow-hidden">
                  {settings.sshHosts.map((h) => {
                    const testRes = hostTestResults[h.id];
                    return (
                      <div key={h.id} className="px-3 py-2.5 bg-[#F8FAFC] dark:bg-[#141822] space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {h.alias}
                            </span>
                            <span className="text-slate-500 font-mono text-[11px] ml-2">
                              {h.user}@{h.hostName}:{h.port} · {h.identityFile}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={testingHostId === h.id}
                              onClick={() => handleTestSshHost(h)}
                              className="px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#323C52] text-[11px] text-slate-700 dark:text-slate-200 hover:border-teal-500"
                            >
                              {testingHostId === h.id
                                ? 'Testing...'
                                : runtimeInfo?.isTauri
                                  ? 'Test SSH'
                                  : 'Copy Test Cmd'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveSshHost(h.id)}
                              className="p-1 rounded text-slate-400 hover:text-rose-500"
                              title="Remove SSH host"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {testRes && (
                          <div
                            className={`text-[11px] font-mono px-2 py-1 rounded ${
                              testRes.ok
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {testRes.message}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add Custom SSH Host Form */}
                <form onSubmit={handleAddSshHost} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-3">
                    <label className="block text-[10.5px] text-slate-500 mb-1">Host Alias</label>
                    <input
                      type="text"
                      value={newHostAlias}
                      onChange={(e) => setNewHostAlias(e.target.value)}
                      placeholder="git-work"
                      className="w-full h-8 px-2 text-xs font-mono rounded bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="block text-[10.5px] text-slate-500 mb-1">HostName</label>
                    <input
                      type="text"
                      value={newHostName}
                      onChange={(e) => setNewHostName(e.target.value)}
                      placeholder="git.company.com"
                      required
                      className="w-full h-8 px-2 text-xs font-mono rounded bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10.5px] text-slate-500 mb-1">User / Port</label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={newHostUser}
                        onChange={(e) => setNewHostUser(e.target.value)}
                        className="w-1/2 h-8 px-1.5 text-xs font-mono rounded bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={newHostPort}
                        onChange={(e) => setNewHostPort(e.target.value)}
                        className="w-1/2 h-8 px-1.5 text-xs font-mono rounded bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div className="col-span-3">
                    <label className="block text-[10.5px] text-slate-500 mb-1">IdentityFile</label>
                    <input
                      type="text"
                      value={newHostIdentity}
                      onChange={(e) => setNewHostIdentity(e.target.value)}
                      className="w-full h-8 px-2 text-xs font-mono rounded bg-white dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="col-span-1">
                    <button
                      type="submit"
                      className="w-full h-8 flex items-center justify-center rounded bg-teal-600 hover:bg-teal-700 text-white"
                      title="Add SSH Host"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </form>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Generated ~/.ssh/config
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText('ssh-config', renderedSshConfig)}
                      className="flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      {copiedId === 'ssh-config' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedId === 'ssh-config' ? 'Copied' : 'Copy Config'}</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded bg-[#F8FAFC] dark:bg-[#11141C] font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto max-h-48">
                    {renderedSshConfig}
                  </pre>
                </div>
              </div>
            </>
          )}

          {/* ---------------- 6. EDITOR & TERMINAL ---------------- */}
          {activeTab === 'terminal' && (
            <>
              <SectionTitle
                title="Editor &amp; Terminal"
                subtitle="Configure the integrated Git CLI terminal and diff viewer formatting."
              />

              <div className="divide-y divide-[#E2E8F0] dark:divide-[#242B3C]">
                <SettingRow
                  label="Default Desktop Shell"
                  description="Shell profile spawned when opening an interactive shell in Tauri desktop."
                >
                  <select
                    value={settings.terminalShell}
                    onChange={(e) =>
                      onUpdateSettings({
                        terminalShell: e.target.value as UserSettings['terminalShell'],
                      })
                    }
                    className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100"
                  >
                    <option value="zsh">/bin/zsh</option>
                    <option value="bash">/bin/bash</option>
                    <option value="fish">/usr/bin/fish</option>
                    <option value="pwsh">pwsh (PowerShell)</option>
                  </select>
                </SettingRow>

                <SettingRow
                  label="Terminal Font Size"
                  description="Font size inside the bottom integrated Git CLI."
                >
                  <SegmentedChoice
                    value={String(settings.terminalFontSize)}
                    options={[
                      { value: '12', label: '12px' },
                      { value: '13', label: '13px' },
                      { value: '14', label: '14px' },
                    ]}
                    onChange={(v) =>
                      onUpdateSettings({
                        terminalFontSize: Number(v) as UserSettings['terminalFontSize'],
                      })
                    }
                  />
                </SettingRow>

                <SettingRow
                  label="Diff Line Wrapping"
                  description="Wrap long source lines instead of scrolling horizontally in Unified Diff."
                >
                  <ToggleSwitch
                    checked={settings.diffLineWrap}
                    onChange={(v) => onUpdateSettings({ diffLineWrap: v })}
                  />
                </SettingRow>

                <SettingRow
                  label="Editor Tab Width"
                  description="Number of spaces rendered per indentation level."
                >
                  <SegmentedChoice
                    value={String(settings.tabSize)}
                    options={[
                      { value: '2', label: '2 spaces' },
                      { value: '4', label: '4 spaces' },
                    ]}
                    onChange={(v) =>
                      onUpdateSettings({ tabSize: Number(v) as UserSettings['tabSize'] })
                    }
                  />
                </SettingRow>
              </div>
            </>
          )}

          {/* ---------------- 7. DESKTOP APP & RELEASES (TAURI CROSS-PLATFORM) ---------------- */}
          {activeTab === 'desktop' && (
            <>
              <SectionTitle
                title="Desktop Releases &amp; Downloads"
                subtitle="Download native Gitdrasil installers (.dmg, .exe, .msi, .deb, .rpm, .AppImage, .flatpak) and the VS Code extension (.vsix)."
              />

              <ReleaseCenter
                settings={settings}
                onUpdateSettings={onUpdateSettings}
                onNotify={onNotify}
              />
            </>
          )}

          {/* ---------------- 8. KEYBOARD SHORTCUTS ---------------- */}
          {activeTab === 'shortcuts' && (
            <>
              <SectionTitle
                title="Keyboard Shortcuts"
                subtitle="Fast keyboard navigation modeled after GitKraken."
              />

              <div className="relative max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={shortcutFilter}
                  onChange={(e) => setShortcutFilter(e.target.value)}
                  placeholder="Filter shortcuts..."
                  className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-white dark:bg-[#191D28] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="border border-[#CBD5E1] dark:border-[#2A3245] rounded-lg overflow-hidden divide-y divide-[#E2E8F0] dark:divide-[#242B3C] bg-white dark:bg-[#191D28]">
                {SHORTCUTS.filter(
                  (s) =>
                    !shortcutFilter.trim() ||
                    s.action.toLowerCase().includes(shortcutFilter.toLowerCase()) ||
                    s.keys.toLowerCase().includes(shortcutFilter.toLowerCase())
                ).map((s) => (
                  <div
                    key={s.keys}
                    className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {s.action}
                      </span>
                      <span className="text-slate-400 ml-2">· {s.category}</span>
                    </div>
                    <kbd className="px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#13161E] border border-[#CBD5E1] dark:border-[#2E364A] font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {s.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const SectionTitle: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div>
    <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50">
      {title}
    </h1>
    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>
  </div>
);

const SettingRow: React.FC<{
  label: string;
  description: string;
  children: React.ReactNode;
}> = ({ label, description, children }) => (
  <div className="py-4 flex items-center justify-between gap-6">
    <div className="min-w-0">
      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</div>
      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">{description}</div>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const ToggleSwitch: React.FC<{ checked: boolean; onChange: (val: boolean) => void }> = ({
  checked,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
      checked ? 'bg-teal-600' : 'bg-slate-300 dark:bg-[#2F384E]'
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
        checked ? 'translate-x-4.5' : 'translate-x-1'
      }`}
    />
  </button>
);

function SegmentedChoice<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (val: T) => void;
}) {
  return (
    <div className="flex items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-[#1B202E] border border-[#CBD5E1] dark:border-[#2E364A]">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
            value === opt.value
              ? 'bg-white dark:bg-[#2A3348] text-slate-900 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
