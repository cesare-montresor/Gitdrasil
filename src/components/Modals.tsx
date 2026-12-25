import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Command,
  Download,
  FolderGit2,
  FolderOpen,
  FolderUp,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  Globe,
  HardDrive,
  Loader2,
  Plus,
  Search,
  Server,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { RepoState } from '../git/types';
import {
  GitProviderId,
  ProviderStatusInfo,
  RemoteRepoSummary,
  buildAuthenticatedCloneUrl,
  cloneRemoteRepo,
  fetchAuthStatus,
  fetchProviderRepos,
  hydrateClonedRepo,
} from '../lib/apiClient';
import { RecentLocalRepo, readNativeFolderFiles } from '../lib/nativeGitBridge';

/* -------------------------------------------------------------------------- */
/* 1. Prompt Input Modal (Create Branch / Create Tag / Stash Message)         */
/* -------------------------------------------------------------------------- */
export interface PromptModalConfig {
  kind: 'branch' | 'tag' | 'stash' | 'rename-branch' | 'edit-commit';
  title: string;
  subtitle?: string;
  placeholder: string;
  confirmLabel: string;
  commitId?: string;
  branchName?: string;
  defaultValue?: string;
}

export const PromptModal: React.FC<{
  config: PromptModalConfig | null;
  onClose: () => void;
  onConfirm: (value: string) => void;
}> = ({ config, onClose, onConfirm }) => {
  const [val, setVal] = useState('');

  useEffect(() => {
    setVal(config?.defaultValue ?? '');
  }, [config]);

  if (!config) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!val.trim() && config.kind !== 'stash') return;
    onConfirm(val.trim());
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl p-5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {config.kind === 'branch' || config.kind === 'rename-branch' ? (
              <GitBranchPlus className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            ) : config.kind === 'tag' ? (
              <Tag className="w-4 h-4 text-amber-500" />
            ) : (
              <GitBranch className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            )}
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {config.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {config.subtitle && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono">
            {config.subtitle}
          </p>
        )}

        <input
          type="text"
          autoFocus
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={config.placeholder}
          className="mt-4 w-full h-9 px-3 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
        />

        <div className="flex items-center justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252C3E]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!val.trim() && config.kind !== 'stash'}
            className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white transition-colors"
          >
            {config.confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Repository Hub Modal (Open & Recent / Clone by Provider / Create)       */
/* -------------------------------------------------------------------------- */
type RepoHubTab = 'open' | 'clone' | 'create';

type CloneProviderSourceId =
  | 'url'
  | 'github'
  | 'github-enterprise'
  | 'gitlab'
  | 'gitlab-self'
  | 'bitbucket'
  | 'bitbucket-dc'
  | 'azure';

interface CloneProviderOption {
  id: CloneProviderSourceId;
  label: string;
  serviceName: string;
  apiProvider?: GitProviderId;
  placeholder: string;
  urlPrefix?: string;
}

const CLONE_PROVIDERS: CloneProviderOption[] = [
  {
    id: 'url',
    label: 'Clone with URL',
    serviceName: 'URL',
    placeholder: 'https://github.com/org/repo.git or git@github.com:org/repo.git',
  },
  {
    id: 'github',
    label: 'GitHub.com',
    serviceName: 'GitHub',
    apiProvider: 'github',
    placeholder: 'owner/repo or https://github.com/owner/repo.git',
    urlPrefix: 'https://github.com/',
  },
  {
    id: 'github-enterprise',
    label: 'GitHub Enterprise Server',
    serviceName: 'GitHub Enterprise',
    apiProvider: 'custom',
    placeholder: 'https://github.company.com/org/repo.git',
  },
  {
    id: 'gitlab',
    label: 'GitLab.com',
    serviceName: 'GitLab',
    apiProvider: 'gitlab',
    placeholder: 'group/project or https://gitlab.com/group/project.git',
    urlPrefix: 'https://gitlab.com/',
  },
  {
    id: 'gitlab-self',
    label: 'GitLab (Self-Managed)',
    serviceName: 'GitLab (Self-Managed)',
    apiProvider: 'custom',
    placeholder: 'https://gitlab.company.com/group/project.git',
  },
  {
    id: 'bitbucket',
    label: 'Bitbucket.org',
    serviceName: 'Bitbucket',
    apiProvider: 'bitbucket',
    placeholder: 'workspace/repo or https://bitbucket.org/workspace/repo.git',
    urlPrefix: 'https://bitbucket.org/',
  },
  {
    id: 'bitbucket-dc',
    label: 'Bitbucket Data Center',
    serviceName: 'Bitbucket Data Center',
    apiProvider: 'custom',
    placeholder: 'https://bitbucket.company.com/scm/proj/repo.git',
  },
  {
    id: 'azure',
    label: 'Azure DevOps',
    serviceName: 'Azure DevOps',
    apiProvider: 'custom',
    placeholder: 'https://dev.azure.com/org/project/_git/repo',
  },
];

interface DirectoryPickerHandle {
  name: string;
  entries: () => AsyncIterable<[string, DirectoryPickerEntry]>;
}

interface DirectoryPickerEntry {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  entries?: () => AsyncIterable<[string, DirectoryPickerEntry]>;
}

async function readFilesFromDirectoryHandle(
  handle: DirectoryPickerHandle,
  prefix = '',
  out: Record<string, string> = {},
  maxFiles = 60
): Promise<Record<string, string>> {
  for await (const [name, entry] of handle.entries()) {
    if (Object.keys(out).length >= maxFiles) break;
    if (name === '.git' || name === 'node_modules' || name === 'target' || name === 'dist') {
      continue;
    }
    const rel = prefix ? `${prefix}/${name}` : name;
    if (entry.kind === 'directory' && entry.entries) {
      await readFilesFromDirectoryHandle(
        { name, entries: entry.entries.bind(entry) },
        rel,
        out,
        maxFiles
      );
    } else if (entry.kind === 'file' && entry.getFile) {
      const file = await entry.getFile();
      if (file.size > 180_000) continue;
      const text = await file.text();
      if (!text.includes('\u0000')) {
        out[rel] = text;
      }
    }
  }
  return out;
}

function deriveFolderNameFromUrl(raw: string): string {
  const cleaned = raw.trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  if (!cleaned) return '';
  const tail = cleaned.split(/[/:]/).pop() || '';
  return tail.trim();
}

function normalizeCloneUrl(input: string, provider: CloneProviderOption): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|ssh:\/\/|git@|file:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (provider.urlPrefix && /^[\w.-]+\/[\w.-]+/.test(trimmed)) {
    return `${provider.urlPrefix}${trimmed.replace(/\.git$/i, '')}.git`;
  }
  return trimmed;
}

export const RepoManagerModal: React.FC<{
  open: boolean;
  initialTab?: RepoHubTab;
  isDesktop: boolean;
  defaultCloneDir: string;
  defaultBranchName: string;
  recentRepos: RecentLocalRepo[];
  onClose: () => void;
  onOpenIntegrations: (provider?: GitProviderId) => void;
  onOpenNativePath: (path: string) => Promise<void>;
  onRemoveRecentRepo: (path: string) => void;
  onPickNativeFolder: () => Promise<string | null>;
  onCloneNativeRepo: (
    remoteUrl: string,
    destDir: string,
    options?: { shallow?: boolean; sparse?: boolean }
  ) => Promise<void>;
  onInitNativeRepo: (destDir: string, defaultBranch?: string) => Promise<void>;
  onClonedWebRepo: (repo: RepoState) => void;
  onCreateBlank: (name: string, defaultBranch?: string) => void;
  onImportFolder: (name: string, files: Record<string, string>) => void;
}> = ({
  open,
  initialTab = 'open',
  isDesktop,
  defaultCloneDir,
  defaultBranchName,
  recentRepos,
  onClose,
  onOpenIntegrations,
  onOpenNativePath,
  onRemoveRecentRepo,
  onPickNativeFolder,
  onCloneNativeRepo,
  onInitNativeRepo,
  onClonedWebRepo,
  onCreateBlank,
  onImportFolder,
}) => {
  const [activeTab, setActiveTab] = useState<RepoHubTab>(initialTab);
  const [recentSearch, setRecentSearch] = useState('');
  const [nativePath, setNativePath] = useState('');

  // Clone tab state
  const [cloneSource, setCloneSource] = useState<CloneProviderSourceId>('url');
  const [cloneDestDir, setCloneDestDir] = useState(defaultCloneDir || '~/Projects');
  const [cloneInput, setCloneInput] = useState('');
  const [shallowClone, setShallowClone] = useState(false);
  const [sparseCheckout, setSparseCheckout] = useState(false);
  const [providerRepos, setProviderRepos] = useState<RemoteRepoSummary[]>([]);
  const [loadingProviderRepos, setLoadingProviderRepos] = useState(false);
  const [providerHint, setProviderHint] = useState('');
  const [authProviders, setAuthProviders] = useState<Record<GitProviderId, ProviderStatusInfo | undefined>>({
    github: undefined,
    gitlab: undefined,
    bitbucket: undefined,
    custom: undefined,
  });
  const [checkingAuth, setCheckingAuth] = useState(false);

  // Create tab state
  const [createParentDir, setCreateParentDir] = useState(defaultCloneDir || '~/Projects');
  const [createName, setCreateName] = useState('');
  const [createBranch, setCreateBranch] = useState(defaultBranchName || 'main');
  const [createTargetMode, setCreateTargetMode] = useState<'disk' | 'sandbox'>(
    isDesktop ? 'disk' : 'sandbox'
  );

  // Busy & errors
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Imperatively enforce directory-only picker attributes on fallback <input>
  useEffect(() => {
    const el = folderInputRef.current;
    if (!el) return;
    el.setAttribute('webkitdirectory', '');
    el.setAttribute('directory', '');
    (el as HTMLInputElement & { webkitdirectory?: boolean }).webkitdirectory = true;
  }, [open, activeTab]);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setErrorMsg('');
      setCloneDestDir(defaultCloneDir || '~/Projects');
      setCreateParentDir(defaultCloneDir || '~/Projects');
      setCreateBranch(defaultBranchName || 'main');
      setCreateTargetMode(isDesktop ? 'disk' : 'sandbox');

      let cancelled = false;
      setCheckingAuth(true);
      fetchAuthStatus()
        .then((res) => {
          if (cancelled) return;
          const map: Record<GitProviderId, ProviderStatusInfo | undefined> = {
            github: undefined,
            gitlab: undefined,
            bitbucket: undefined,
            custom: undefined,
          };
          for (const p of res.providers) {
            map[p.id] = p;
          }
          setAuthProviders(map);
        })
        .catch(() => {
          // Offline / standalone desktop mode without OAuth server
        })
        .finally(() => {
          if (!cancelled) setCheckingAuth(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [open, initialTab, defaultCloneDir, defaultBranchName, isDesktop]);

  const activeProviderOpt = useMemo(
    () => CLONE_PROVIDERS.find((p) => p.id === cloneSource) ?? CLONE_PROVIDERS[0],
    [cloneSource]
  );

  const isSelectedProviderConnected = useMemo(() => {
    if (cloneSource === 'url') return true;
    const apiProv = activeProviderOpt.apiProvider;
    if (!apiProv) return true;
    return Boolean(authProviders[apiProv]?.connected);
  }, [cloneSource, activeProviderOpt, authProviders]);

  // When switching to a connected provider tab in Clone, fetch remote repos
  useEffect(() => {
    if (!open || activeTab !== 'clone') return;
    const apiProv = activeProviderOpt.apiProvider;
    setProviderRepos([]);
    setProviderHint('');
    if (!apiProv || !isSelectedProviderConnected) return;

    let cancelled = false;
    setLoadingProviderRepos(true);
    fetchProviderRepos(apiProv)
      .then((list) => {
        if (!cancelled) {
          setProviderRepos(list);
          if (list.length === 0) {
            setProviderHint('No repositories returned — paste any URL or owner/repo below.');
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProviderHint('Unable to list remote repositories — paste any repository URL below.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProviderRepos(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, activeTab, activeProviderOpt, isSelectedProviderConnected]);

  if (!open) return null;

  const filteredRecents = recentSearch.trim()
    ? recentRepos.filter(
        (r) =>
          r.name.toLowerCase().includes(recentSearch.trim().toLowerCase()) ||
          r.path.toLowerCase().includes(recentSearch.trim().toLowerCase())
      )
    : recentRepos;

  const normalizedCloneUrl = normalizeCloneUrl(cloneInput, activeProviderOpt);
  const derivedCloneFolder = deriveFolderNameFromUrl(normalizedCloneUrl);
  const fullClonePreview =
    cloneDestDir.trim() && derivedCloneFolder
      ? `${cloneDestDir.trim().replace(/[\\/]+$/, '')}/${derivedCloneFolder}`
      : cloneDestDir.trim();

  const handleOpenDiskPath = async (pathToOpen: string) => {
    if (!pathToOpen.trim()) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await onOpenNativePath(pathToOpen.trim());
      setNativePath('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open local Git repository.');
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseAndOpen = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const picked = await onPickNativeFolder();
      if (picked) {
        await onOpenNativePath(picked);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Selected folder is not a Git repository.');
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseCloneDir = async () => {
    try {
      const picked = await onPickNativeFolder();
      if (picked) setCloneDestDir(picked);
    } catch {
      // ignore
    }
  };

  const handleBrowseCreateDir = async () => {
    try {
      const picked = await onPickNativeFolder();
      if (picked) setCreateParentDir(picked);
    } catch {
      // ignore
    }
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedCloneUrl) return;
    setBusy(true);
    setErrorMsg('');
    try {
      if (isDesktop) {
        const inferredProvider: GitProviderId | undefined =
          activeProviderOpt.apiProvider ??
          (normalizedCloneUrl.includes('github.com')
            ? 'github'
            : normalizedCloneUrl.includes('gitlab.com')
              ? 'gitlab'
              : normalizedCloneUrl.includes('bitbucket.org')
                ? 'bitbucket'
                : undefined);
        const cloneUrlWithAuth = inferredProvider
          ? buildAuthenticatedCloneUrl(inferredProvider, normalizedCloneUrl)
          : normalizedCloneUrl;
        await onCloneNativeRepo(cloneUrlWithAuth, cloneDestDir.trim() || '~/Projects', {
          shallow: shallowClone,
          sparse: sparseCheckout,
        });
        setCloneInput('');
        onClose();
      } else {
        // Web mode fallback: clone via backend provider API if connected
        const apiProv = activeProviderOpt.apiProvider ?? 'github';
        const repoSpec = cloneInput
          .trim()
          .replace(/^https?:\/\/[^/]+\//i, '')
          .replace(/\.git$/i, '');
        const payload = await cloneRemoteRepo(apiProv, repoSpec);
        onClonedWebRepo(hydrateClonedRepo(payload));
        setCloneInput('');
        onClose();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isDesktop
            ? 'Git clone failed.'
            : 'Web clone requires a connected provider in Integrations, or use the native Desktop app to clone any URL directly to disk.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    setErrorMsg('');
    if (isDesktop && createTargetMode === 'disk') {
      setBusy(true);
      try {
        const cleanParent = createParentDir.trim().replace(/[\\/]+$/, '');
        const targetPath =
          createName.includes('/') || createName.includes('\\')
            ? createName.trim()
            : cleanParent
              ? `${cleanParent}/${createName.trim()}`
              : createName.trim();
        await onInitNativeRepo(targetPath, createBranch.trim() || 'main');
        setCreateName('');
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to initialize local repository.');
      } finally {
        setBusy(false);
      }
      return;
    }

    onCreateBlank(createName.trim(), createBranch.trim() || 'main');
    setCreateName('');
    onClose();
  };

  const handlePickSandboxFolder = async () => {
    setErrorMsg('');
    // 1. Desktop (Tauri): ALWAYS use native OS folder picker (never WebKitGTK file input)
    if (isDesktop) {
      setBusy(true);
      try {
        const picked = await onPickNativeFolder();
        if (!picked) return;
        const files = await readNativeFolderFiles(picked);
        if (Object.keys(files).length === 0) {
          setErrorMsg('No readable text source files found in the selected folder.');
          return;
        }
        const folderName = picked.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'imported-repo';
        onImportFolder(folderName, files);
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to read selected folder.');
      } finally {
        setBusy(false);
      }
      return;
    }

    // 2. Modern Web Browsers: File System Access API true folder picker
    const pickerWin = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryPickerHandle>;
    };
    if (typeof pickerWin.showDirectoryPicker === 'function') {
      setBusy(true);
      try {
        const dirHandle = await pickerWin.showDirectoryPicker({ mode: 'read' });
        const files = await readFilesFromDirectoryHandle(dirHandle);
        if (Object.keys(files).length === 0) {
          setErrorMsg('No readable text source files found in the selected folder.');
          return;
        }
        onImportFolder(dirHandle.name || 'imported-repo', files);
        onClose();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fallback to hidden directory input if browser blocks showDirectoryPicker inside an iframe
        folderInputRef.current?.click();
      } finally {
        setBusy(false);
      }
      return;
    }

    // 3. Fallback for browsers without showDirectoryPicker
    folderInputRef.current?.click();
  };

  const handleFolderSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const files: Record<string, string> = {};
      const firstRel = (fileList[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const rootFolder = firstRel.split('/')[0] || 'imported-repo';

      const maxFiles = 60;
      let count = 0;
      for (const file of Array.from(fileList)) {
        if (count >= maxFiles) break;
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const stripped = rel.includes('/') ? rel.slice(rel.indexOf('/') + 1) : rel;
        if (
          stripped.startsWith('.git/') ||
          stripped.includes('node_modules/') ||
          file.size > 180_000
        ) {
          continue;
        }
        const text = await file.text();
        if (!text.includes('\u0000')) {
          files[stripped] = text;
          count++;
        }
      }

      if (Object.keys(files).length === 0) {
        setErrorMsg('No readable text source files found in the selected folder.');
      } else {
        onImportFolder(rootFolder, files);
        onClose();
      }
    } catch {
      setErrorMsg('Unable to read files from the selected folder.');
    } finally {
      e.target.value = '';
      setBusy(false);
    }
  };

  const filteredProviderRepos = cloneInput.trim()
    ? providerRepos.filter(
        (r) =>
          r.fullName.toLowerCase().includes(cloneInput.trim().toLowerCase()) ||
          r.name.toLowerCase().includes(cloneInput.trim().toLowerCase())
      )
    : providerRepos;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {/* Header with Open / Clone / Create Tabs */}
        <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0 bg-[var(--surface-sidebar)]">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Repositories</h3>
            </div>
            <div className="flex items-center gap-1 bg-[var(--surface-canvas)] p-0.5 rounded-md border border-[var(--border-subtle)]">
              {(
                [
                  { id: 'open', label: 'Open', icon: FolderOpen },
                  { id: 'clone', label: 'Clone', icon: Download },
                  { id: 'create', label: 'Create', icon: Plus },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setErrorMsg('');
                  }}
                  className={`flex items-center gap-1.5 h-7 px-3 rounded text-xs font-medium transition-colors ${
                    activeTab === id
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline font-mono text-[10.5px] text-[var(--text-muted)]">
              {isDesktop ? 'Native Desktop Git' : 'Web Sandbox'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close repositories dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* TAB 1: OPEN & RECENT REPOSITORIES */}
        {activeTab === 'open' && (
          <div className="p-5 space-y-5 overflow-y-auto flex-1">
            {/* Open Local Repository from Disk */}
            <div className="rounded-lg border border-teal-500/35 bg-teal-500/5 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  <HardDrive className="w-4 h-4 text-emerald-500" />
                  <span>Open a Local Git Repository</span>
                </div>
                <span className="font-mono text-[10.5px] text-teal-600 dark:text-teal-400">
                  {isDesktop ? 'Direct .git + system git' : 'Available in Desktop App'}
                </span>
              </div>

              {isDesktop ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleBrowseAndOpen}
                    className="flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{busy ? 'Opening...' : 'Open a Repo...'}</span>
                  </button>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleOpenDiskPath(nativePath);
                    }}
                    className="flex-1 min-w-[220px] flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={nativePath}
                      onChange={(e) => setNativePath(e.target.value)}
                      placeholder="/home/user/Projects/my-repo or C:\dev\my-repo"
                      className="flex-1 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                    />
                    <button
                      type="submit"
                      disabled={busy || !nativePath.trim()}
                      className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500 disabled:opacity-45"
                    >
                      Open
                    </button>
                  </form>
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Running in browser sandbox mode. Download the native Gitdrasil desktop app to open local `.git` repositories directly from disk and run real Git commands.
                </p>
              )}
            </div>

            {/* Searchable Recent Repositories List */}
            {isDesktop && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Recent Local Repositories
                  </span>
                  <div className="relative w-56">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={recentSearch}
                      onChange={(e) => setRecentSearch(e.target.value)}
                      placeholder="Filter recent repos..."
                      className="w-full h-7 pl-8 pr-2.5 text-xs rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                    />
                  </div>
                </div>

                {filteredRecents.length === 0 ? (
                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-5 text-center text-xs text-[var(--text-muted)]">
                    {recentRepos.length === 0
                      ? 'Repositories you open or clone on this computer will appear here for one-click access.'
                      : 'No matching recent repositories.'}
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] divide-y divide-[var(--border-subtle)]">
                    {filteredRecents.map((item) => (
                      <div
                        key={item.path}
                        className="group flex items-center justify-between gap-3 px-3 py-2 hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleOpenDiskPath(item.path)}
                          className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                        >
                          <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 shrink-0">
                            {item.name}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                            {item.path}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveRecentRepo(item.path)}
                          title="Remove from recent list"
                          className="p-1 rounded text-[var(--text-muted)] hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sandbox Folder Import */}
            <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Import Local Project Folder
                </div>
                <p className="text-[11.5px] text-[var(--text-muted)]">
                  Load up to 60 text files into an isolated in-memory Git workspace.
                </p>
              </div>
              <div>
                <input
                  ref={folderInputRef}
                  type="file"
                  {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  multiple
                  onChange={handleFolderSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePickSandboxFolder()}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/70 transition-colors"
                >
                  <FolderUp className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Choose Folder...</span>
                </button>
              </div>
            </div>

            {errorMsg && <p className="text-xs text-rose-500">{errorMsg}</p>}
          </div>
        )}

        {/* TAB 2: CLONE A REPOSITORY (2-Column Provider Layout) */}
        {activeTab === 'clone' && (
          <div className="flex flex-1 min-h-[380px] overflow-hidden">
            {/* Left Provider Rail */}
            <aside className="w-52 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--surface-sidebar)] py-2 overflow-y-auto">
              {CLONE_PROVIDERS.map((prov) => {
                const selected = prov.id === cloneSource;
                const Icon =
                  prov.id === 'url'
                    ? Globe
                    : prov.id.includes('enterprise') || prov.id.includes('self') || prov.id.includes('dc')
                      ? Server
                      : Cloud;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => {
                      setCloneSource(prov.id);
                      setErrorMsg('');
                    }}
                    className={`w-full px-3.5 py-2 flex items-center gap-2 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-teal-600/18 text-teal-700 dark:text-teal-300 font-semibold border-r-2 border-teal-500'
                        : 'text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{prov.label}</span>
                  </button>
                );
              })}
            </aside>

            {/* Right Clone Panel */}
            {cloneSource !== 'url' && !checkingAuth && !isSelectedProviderConnected ? (
              <div className="flex-1 p-6 flex flex-col">
                <h4 className="text-sm font-semibold text-[var(--text-primary)]">Clone a Repo</h4>
                <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 pb-8">
                  <p className="text-xs text-[var(--text-muted)]">
                    {activeProviderOpt.serviceName} is not connected
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenIntegrations(activeProviderOpt.apiProvider ?? 'github');
                    }}
                    className="h-8 px-4 rounded-md text-xs font-semibold border border-emerald-500/70 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                  >
                    Connect to {activeProviderOpt.serviceName}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCloneSource('url');
                      setErrorMsg('');
                    }}
                    className="text-[11px] text-[var(--text-muted)] hover:text-teal-600 dark:hover:text-teal-400 hover:underline mt-1"
                  >
                    Or clone directly with URL
                  </button>
                </div>
              </div>
            ) : (
            <form
              onSubmit={handleCloneSubmit}
              className="flex-1 p-5 flex flex-col justify-between gap-4 overflow-y-auto"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                      Clone a Repo{cloneSource === 'url' ? '' : ` — ${activeProviderOpt.label}`}
                    </h4>
                    <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                      {isDesktop
                        ? 'Clones directly onto your local filesystem using your Git credentials & SSH keys.'
                        : 'Clones via connected provider integration in web mode, or directly to disk in the Desktop app.'}
                    </p>
                  </div>
                  {activeProviderOpt.apiProvider && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenIntegrations(activeProviderOpt.apiProvider);
                      }}
                      className="text-[11px] font-medium text-teal-600 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Manage Account
                    </button>
                  )}
                </div>

                {/* Where to clone to */}
                {isDesktop && (
                  <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                    <label className="text-xs text-[var(--text-muted)] text-right">
                      Where to clone to
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={cloneDestDir}
                        onChange={(e) => setCloneDestDir(e.target.value)}
                        placeholder="~/Projects"
                        className="flex-1 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleBrowseCloneDir()}
                        className="h-8 px-3 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
                      >
                        Browse
                      </button>
                    </div>
                  </div>
                )}

                {/* Repository URL or Search Remote */}
                <div className="grid grid-cols-[130px_1fr] items-start gap-3">
                  <label className="text-xs text-[var(--text-muted)] text-right pt-1.5">
                    {cloneSource === 'url' ? 'Repository URL' : 'Repository to clone'}
                  </label>
                  <div className="space-y-2">
                    <div className="relative">
                      <input
                        type="text"
                        value={cloneInput}
                        onChange={(e) => setCloneInput(e.target.value)}
                        placeholder={activeProviderOpt.placeholder}
                        className="w-full h-8 px-2.5 pr-8 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                      />
                      {loadingProviderRepos && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2" />
                      )}
                    </div>

                    {/* Searchable Connected Provider Repos List */}
                    {filteredProviderRepos.length > 0 && (
                      <div className="max-h-32 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--surface-canvas)] divide-y divide-[var(--border-subtle)]">
                        {filteredProviderRepos.slice(0, 12).map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setCloneInput(r.cloneUrl || r.fullName)}
                            className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-xs hover:bg-[var(--surface-hover)]"
                          >
                            <span className="font-mono text-[var(--text-primary)] truncate">
                              {r.fullName}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                              {r.isPrivate ? 'Private' : 'Public'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {providerHint && providerRepos.length === 0 && (
                      <p className="text-[11px] text-[var(--text-muted)]">{providerHint}</p>
                    )}

                    {isDesktop && fullClonePreview && derivedCloneFolder && (
                      <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                        Full path: <span className="text-[var(--text-primary)]">{fullClonePreview}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Shallow Clone & Sparse Checkout */}
                {isDesktop && (
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                      <span className="text-xs text-[var(--text-muted)] text-right">
                        Shallow Clone
                      </span>
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={shallowClone}
                          onChange={(e) => setShallowClone(e.target.checked)}
                          className="rounded border-[var(--border-subtle)] accent-teal-600"
                        />
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          Fetch only the latest commit (<code className="font-mono">--depth 1</code>)
                        </span>
                      </label>
                    </div>
                    <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                      <span className="text-xs text-[var(--text-muted)] text-right">
                        Sparse Checkout
                      </span>
                      <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={sparseCheckout}
                          onChange={(e) => setSparseCheckout(e.target.checked)}
                          className="rounded border-[var(--border-subtle)] accent-teal-600"
                        />
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          Initialize with sparse working directory (<code className="font-mono">--sparse</code>)
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {errorMsg && <p className="text-xs text-rose-500">{errorMsg}</p>}
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-3 rounded-md text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !normalizedCloneUrl}
                  className="flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white transition-colors"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{busy ? 'Cloning...' : 'Clone the repo!'}</span>
                </button>
              </div>
            </form>
            )}
          </div>
        )}

        {/* TAB 3: CREATE / INIT NEW REPOSITORY */}
        {activeTab === 'create' && (
          <form onSubmit={handleCreateSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
            {isDesktop && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateTargetMode('disk')}
                  className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border transition-colors ${
                    createTargetMode === 'disk'
                      ? 'border-teal-500 bg-teal-600/15 text-teal-700 dark:text-teal-300'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-muted)]'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Local Disk Repository</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreateTargetMode('sandbox')}
                  className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border transition-colors ${
                    createTargetMode === 'sandbox'
                      ? 'border-teal-500 bg-teal-600/15 text-teal-700 dark:text-teal-300'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-muted)]'
                  }`}
                >
                  <FolderGit2 className="w-3.5 h-3.5" />
                  <span>In-Memory Sandbox</span>
                </button>
              </div>
            )}

            <div className="space-y-3">
              {isDesktop && createTargetMode === 'disk' && (
                <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <label className="text-xs text-[var(--text-muted)] text-right">
                    Initialize in
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={createParentDir}
                      onChange={(e) => setCreateParentDir(e.target.value)}
                      placeholder="~/Projects"
                      className="flex-1 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                    />
                    <button
                      type="button"
                      onClick={() => void handleBrowseCreateDir()}
                      className="h-8 px-3 rounded-md text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white whitespace-nowrap"
                    >
                      Browse
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                <label className="text-xs text-[var(--text-muted)] text-right">
                  Repository Name
                </label>
                <input
                  type="text"
                  autoFocus
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="e.g. photon-router"
                  className="h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                />
              </div>

              <div className="grid grid-cols-[130px_1fr] items-center gap-3">
                <label className="text-xs text-[var(--text-muted)] text-right">
                  Default Branch
                </label>
                <input
                  type="text"
                  value={createBranch}
                  onChange={(e) => setCreateBranch(e.target.value)}
                  placeholder="main"
                  className="w-44 h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
                />
              </div>
            </div>

            {errorMsg && <p className="text-xs text-rose-500">{errorMsg}</p>}

            <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3 rounded-md text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !createName.trim()}
                className="flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 disabled:opacity-45 text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{busy ? 'Creating...' : 'Create Repository'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Command Palette (Ctrl+K / Cmd+K)                                        */
/* -------------------------------------------------------------------------- */
export interface PaletteCommand {
  id: string;
  label: string;
  detail?: string;
  group: string;
  action: () => void;
}

export const CommandPaletteModal: React.FC<{
  open: boolean;
  repo?: RepoState;
  commands: PaletteCommand[];
  onClose: () => void;
}> = ({ open, repo, commands, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? commands.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          (c.detail?.toLowerCase().includes(q) ?? false) ||
          c.group.toLowerCase().includes(q)
      )
    : commands;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].action();
      onClose();
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-20 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-lg bg-[var(--surface-panel)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-3.5 h-11 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={repo ? `Run Git command in ${repo.name}...` : 'Run Gitdrasil command...'}
            className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-slate-400 focus:outline-none"
          />
          <span className="font-mono text-[10px] text-slate-400">ESC</span>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No matching commands found.
            </div>
          ) : (
            filtered.slice(0, 18).map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  cmd.action();
                  onClose();
                }}
                className={`w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                  idx === activeIndex
                    ? 'bg-teal-600/14 text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {cmd.group === 'Checkout Branch' ? (
                    <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  ) : cmd.group === 'Merge Branch' ? (
                    <GitMerge className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  ) : (
                    <Command className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="font-medium truncate">{cmd.label}</span>
                  {cmd.detail && (
                    <span className="font-mono text-[11px] text-slate-400 truncate">
                      {cmd.detail}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">{cmd.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
