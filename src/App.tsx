import { Component, Suspense, lazy, type ReactNode, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  abortMerge,
  applyStash,
  checkoutBranch,
  checkoutCommit,
  cherryPickCommit,
  createBranch,
  createCommit,
  createTag,
  createWorkingFile,
  deleteBranch,
  deleteTag,
  deleteWorkingFile,
  discardFile,
  discardHunk,
  dropCommit,
  dropStash,
  editCommitMessage,
  editWorkingFile,
  fetchRemote,
  generateCommitPatch,
  getAllRepoFilePaths,
  getLinearChildrenOfCommit,
  getWorkingChanges,
  GitActionResult,
  interactiveRebase,
  InteractiveRebaseItem,
  markConflictResolved,
  mergeBranch,
  mergePullRequest,
  moveCommit,
  pullBranch,
  pushBranch,
  rebaseOnto,
  redoAction,
  renameBranch,
  resetBranch,
  revertCommit,
  runGitCommand,
  stageAll,
  stageFile,
  stageHunk,
  stashChanges,
  undoAction,
  unstageAll,
  unstageFile,
  unstageHunk,
  updateAllConflictBlocksChoice,
  updateConflictBlockChoice,
  updateConflictManualText,
} from './git/engine';
import { GitProviderId } from './lib/apiClient';
import {
  RecentLocalRepo,
  cloneNativeRepoSnapshot,
  deleteNativeWorkingFile,
  getDesktopRuntimeInfo,
  getNativeCommitChanges,
  hydrateNativeRepo,
  initNativeRepoSnapshot,
  isTauriDesktop,
  loadRecentLocalRepos,
  loadSavedActiveTabId,
  loadSavedNativeRepoPaths,
  openNativeRepoSnapshot,
  pickNativeFolder,
  recordRecentLocalRepo,
  removeRecentLocalRepo,
  runNativeGitCommand,
  saveActiveTabId,
  saveOpenNativeRepoPaths,
  tokenizeShellArgs,
  writeNativeWorkingFile,
} from './lib/nativeGitBridge';
import {
  DEFAULT_SETTINGS,
  loadUserSettings,
  saveUserSettings,
  UserSettings,
} from './lib/settings';
import {
  BUILT_IN_TEMPLATES,
  applyThemePaletteToDocument,
  resolveActiveTemplate,
  resolveEffectivePalette,
} from './lib/themeTemplates';
import { SettingsView, type SettingsTabId } from './components/SettingsView';
import { buildCommitGraph, getHeadCommitId } from './git/graphLayout';
import {
  createBlankRepo,
  loadPersistedRepos,
  savePersistedRepos,
} from './git/workspaceStorage';
import { RepoState, TerminalEntry } from './git/types';
import { TopToolbar } from './components/TopToolbar';
import { WelcomeView } from './components/WelcomeView';
import { RepoSidebar } from './components/RepoSidebar';
import { CommitGraph } from './components/CommitGraph';
import { ActiveDiffRequest, RightInspector } from './components/RightInspector';
import { DiffViewer } from './components/DiffViewer';
import {
  RepoSnapshotView,
  SnapshotRefTarget,
  formatSnapshotLabel,
} from './components/RepoSnapshotView';
import { GitTerminal } from './components/GitTerminal';
import {
  CommandPaletteModal,
  PaletteCommand,
  PromptModal,
  PromptModalConfig,
  RepoManagerModal,
} from './components/Modals';

// Code-split heavy secondary modals/views out of the initial JS bundle
const FileHistoryView = lazy(() =>
  import('./components/FileHistoryView').then((m) => ({ default: m.FileHistoryView }))
);
const ConflictResolver = lazy(() =>
  import('./components/ConflictResolver').then((m) => ({ default: m.ConflictResolver }))
);
const InteractiveRebaseModal = lazy(() =>
  import('./components/InteractiveRebaseModal').then((m) => ({ default: m.InteractiveRebaseModal }))
);

const LazyPanelFallback = () => (
  <div className="flex-1 flex items-center justify-center bg-[var(--surface-canvas)] text-xs text-[var(--text-muted)]">
    Loading view…
  </div>
);

class PanelErrorBoundary extends Component<
  { children: ReactNode; onReset?: () => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 bg-[var(--surface-canvas)] text-center">
          <div className="text-sm font-semibold text-rose-500">Unable to load view</div>
          <p className="text-xs text-[var(--text-muted)] max-w-md font-mono break-words">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset?.();
            }}
            className="h-8 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white"
          >
            Return to Workspace
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ToastState {
  id: number;
  message: string;
  ok: boolean;
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function App() {
  const isDesktop = useMemo(() => isTauriDesktop(), []);
  // Load persisted settings & sandbox repos once on initial mount (avoids double JSON.parse)
  const initialBootRef = useRef<{
    settings: UserSettings;
    repos: RepoState[];
    activeRepoId: string;
  } | null>(null);
  if (!initialBootRef.current) {
    const loadedSettings = loadUserSettings();
    const loadedRepos = loadPersistedRepos();
    const savedActive = loadedSettings.rememberTabs ? loadSavedActiveTabId() : null;
    const initialActive =
      savedActive && loadedRepos.some((r) => r.id === savedActive)
        ? savedActive
        : loadedRepos[0]?.id ?? '';
    initialBootRef.current = {
      settings: loadedSettings,
      repos: loadedRepos,
      activeRepoId: initialActive,
    };
  }
  const [settings, setSettings] = useState<UserSettings>(() => initialBootRef.current!.settings);
  const [repos, setRepos] = useState<RepoState[]>(() => initialBootRef.current!.repos);
  const [activeRepoId, setActiveRepoId] = useState<string>(() => initialBootRef.current!.activeRepoId);
  const [nativeBusy, setNativeBusy] = useState(false);
  const nativeBusyRef = useRef(false);
  const lastFocusRefreshRef = useRef(0);
  const [recentRepos, setRecentRepos] = useState<RecentLocalRepo[]>(() => loadRecentLocalRepos());
  const [desktopHomeDir, setDesktopHomeDir] = useState<string>('');

  // Selection & center view modes
  const [selectedRowId, setSelectedRowId] = useState<string | null>('__WIP__');
  const [selectedStashId, setSelectedStashId] = useState<string | null>(null);
  const [selectedPrId, setSelectedPrId] = useState<number | null>(null);
  const [activeDiff, setActiveDiff] = useState<ActiveDiffRequest | null>(null);
  const [snapshotTarget, setSnapshotTarget] = useState<SnapshotRefTarget | null>(null);
  const [fileHistoryState, setFileHistoryState] = useState<{
    path: string;
    commitId?: string | null;
    returnToSnapshot?: SnapshotRefTarget | null;
  } | null>(null);
  const [conflictViewPath, setConflictViewPath] = useState<string | null>(null);

  // Filters & visibility
  const [searchQuery, setSearchQuery] = useState('');
  const [soloBranches, setSoloBranches] = useState<Set<string>>(new Set());
  const [hiddenBranches, setHiddenBranches] = useState<Set<string>>(new Set());

  // Terminal, Settings, Modals, Toasts
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalLogs, setTerminalLogs] = useState<Record<string, TerminalEntry[]>>({});
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [repoModalOpen, setRepoModalOpen] = useState(false);
  const [repoModalTab, setRepoModalTab] = useState<'open' | 'clone' | 'create'>('open');
  const [settingsView, setSettingsView] = useState<{
    open: boolean;
    tab: SettingsTabId;
    integrationSubTab?: GitProviderId | 'ai';
  }>({ open: false, tab: 'general' });
  const [promptConfig, setPromptConfig] = useState<PromptModalConfig | null>(null);
  const [rebaseBaseCommitId, setRebaseBaseCommitId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const isDark = settings.theme === 'dark';

  const activeRepo = useMemo<RepoState | undefined>(
    () => repos.find((r) => r.id === activeRepoId) ?? repos[0],
    [repos, activeRepoId]
  );

  const openRepoModal = useCallback((tab: 'open' | 'clone' | 'create' = 'open') => {
    setRepoModalTab(tab);
    setRepoModalOpen(true);
  }, []);

  const activeTemplate = useMemo(
    () => resolveActiveTemplate(settings.activeTemplateId, settings.customTemplates),
    [settings.activeTemplateId, settings.customTemplates]
  );

  const effectivePalette = useMemo(
    () =>
      resolveEffectivePalette(
        activeTemplate,
        settings.theme,
        settings.theme === 'dark' ? settings.darkPaletteOverrides : settings.lightPaletteOverrides
      ),
    [activeTemplate, settings.theme, settings.darkPaletteOverrides, settings.lightPaletteOverrides]
  );

  // Sync dark mode class and active custom theme palette CSS tokens on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    applyThemePaletteToDocument(effectivePalette, settings.theme);
  }, [isDark, effectivePalette, settings.theme]);

  // Persist user settings automatically
  useEffect(() => {
    saveUserSettings(settings);
  }, [settings]);

  // Debounced persistence for sandbox repos (flushed on page unload so edits are never lost)
  const latestReposRef = useRef(repos);
  latestReposRef.current = repos;

  useEffect(() => {
    const sandboxOnly = repos.filter((r) => r.sourceMode !== 'native');
    const timer = window.setTimeout(() => {
      savePersistedRepos(sandboxOnly);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [repos]);

  useEffect(() => {
    const flush = () => {
      const sandboxOnly = latestReposRef.current.filter((r) => r.sourceMode !== 'native');
      savePersistedRepos(sandboxOnly);
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  // Persist remembered native repo tab paths & active tab ID independently of sandbox serialization
  useEffect(() => {
    if (!settings.rememberTabs) return;
    const nativePaths = repos
      .filter((r) => r.sourceMode === 'native' && r.localPath)
      .map((r) => r.localPath!);
    saveOpenNativeRepoPaths(nativePaths);
    saveActiveTabId(activeRepoId || '');
  }, [repos, activeRepoId, settings.rememberTabs]);

  // Restore saved local disk repositories in parallel on Tauri Desktop startup
  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    (async () => {
      const info = await getDesktopRuntimeInfo();
      if (cancelled) return;
      if (info?.homeDir) {
        setDesktopHomeDir(info.homeDir);
      }
      if (info && (info.gitUserName || info.gitUserEmail)) {
        setSettings((prev) => ({
          ...prev,
          gitUserName: prev.gitUserName === DEFAULT_SETTINGS.gitUserName && info.gitUserName ? info.gitUserName : prev.gitUserName,
          gitUserEmail: prev.gitUserEmail === DEFAULT_SETTINGS.gitUserEmail && info.gitUserEmail ? info.gitUserEmail : prev.gitUserEmail,
        }));
      }
      if (!settings.rememberTabs) return;
      const savedPaths = loadSavedNativeRepoPaths();
      if (savedPaths.length === 0) return;

      const settled = await Promise.allSettled(
        savedPaths.map((p) => openNativeRepoSnapshot(p))
      );
      if (cancelled) return;
      const hydrated: RepoState[] = [];
      for (const res of settled) {
        if (res.status === 'fulfilled') {
          hydrated.push(
            hydrateNativeRepo(res.value, null, {
              name: info?.gitUserName,
              email: info?.gitUserEmail,
            })
          );
        }
      }
      if (hydrated.length === 0) return;
      setRepos((prev) => {
        const existingIds = new Set(prev.map((r) => r.id));
        return [...hydrated.filter((h) => !existingIds.has(h.id)), ...prev];
      });
      const savedActive = loadSavedActiveTabId();
      if (savedActive && hydrated.some((h) => h.id === savedActive)) {
        setActiveRepoId(savedActive);
      } else {
        setActiveRepoId(hydrated[0].id);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    const merged = { ...settingsRef.current, ...patch };
    setSettings((prev) => ({ ...prev, ...patch }));
    if (patch.gitUserName !== undefined || patch.gitUserEmail !== undefined) {
      const name = merged.gitUserName.trim() || 'Gitdrasil User';
      const email = merged.gitUserEmail.trim() || 'user@gitdrasil.dev';
      const initials = computeInitials(name);
      setRepos((currRepos) =>
        currRepos.map((r) => ({
          ...r,
          currentUser: {
            ...r.currentUser,
            name,
            email,
            initials,
          },
        }))
      );
    }
  }, []);

  const openSettings = useCallback(
    (tab: SettingsTabId = 'general', integrationSubTab?: GitProviderId | 'ai') => {
      setSettingsView({ open: true, tab, integrationSubTab });
    },
    []
  );

  const showToast = useCallback((message: string, ok = true) => {
    const id = Date.now();
    setToast({ id, message, ok });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((cur) => (cur?.id === toast.id ? null : cur));
    }, 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Global keyboard shortcuts (Cmd/Ctrl+K Palette, Cmd/Ctrl+, Settings, Ctrl+` Terminal, Cmd/Ctrl+Z Undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsView((prev) => ({ ...prev, open: !prev.open }));
      } else if (e.key === 'Escape' && settingsView.open && !paletteOpen && !repoModalOpen && !promptConfig) {
        setSettingsView((prev) => ({ ...prev, open: false }));
      } else if (e.ctrlKey && e.key === '`') {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      } else if (!isInput && !settingsView.open && activeRepo && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (activeRepo.sourceMode === 'native') {
          showToast('Use git reset or reflog for native disk repositories.', false);
          return;
        }
        if (e.shiftKey) {
          applyResult(redoAction(activeRepo));
        } else {
          applyResult(undoAction(activeRepo));
        }
      } else if (!isInput && e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (repos[idx]) {
          e.preventDefault();
          handleSelectRepo(repos[idx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const updateActiveRepo = useCallback(
    (nextRepo: RepoState) => {
      setRepos((prev) => prev.map((r) => (r.id === nextRepo.id ? nextRepo : r)));
    },
    []
  );

  const applyResult = useCallback(
    (res: GitActionResult, silent = false): boolean => {
      updateActiveRepo(res.repo);
      if (!silent && res.message) {
        showToast(res.message, res.ok);
      }
      // If a merge conflict just began, open conflict resolver immediately!
      if (res.repo.mergeState?.inProgress) {
        const firstConflict = Object.keys(res.repo.mergeState.conflicts)[0];
        if (firstConflict) {
          setSelectedRowId('__WIP__');
          setSelectedPrId(null);
          setSelectedStashId(null);
          setActiveDiff(null);
          setSnapshotTarget(null);
          setFileHistoryState(null);
          setConflictViewPath(firstConflict);
        }
      } else if (conflictViewPath) {
        setConflictViewPath(null);
      }
      return res.ok;
    },
    [updateActiveRepo, showToast, conflictViewPath]
  );

  // Keep activeDiff synced with live working tree / index changes
  const syncedDiff = useMemo<ActiveDiffRequest | null>(() => {
    if (!activeDiff || !activeRepo) return null;
    if (activeDiff.source === 'unstaged') {
      const oldC = activeRepo.stagingIndex[activeDiff.path] ?? '';
      const newC = activeRepo.workingTree[activeDiff.path] ?? '';
      if (oldC === newC) return null;
      return { ...activeDiff, oldContent: oldC, newContent: newC };
    }
    if (activeDiff.source === 'staged') {
      const headId = getHeadCommitId(activeRepo);
      const headFiles = headId ? activeRepo.commits[headId]?.files ?? {} : {};
      const oldC = headFiles[activeDiff.path] ?? '';
      const newC = activeRepo.stagingIndex[activeDiff.path] ?? '';
      if (oldC === newC) return null;
      return { ...activeDiff, oldContent: oldC, newContent: newC };
    }
    if (activeDiff.source === 'working-file') {
      const oldC = activeRepo.stagingIndex[activeDiff.path] ?? '';
      const newC = activeRepo.workingTree[activeDiff.path] ?? '';
      return { ...activeDiff, oldContent: oldC, newContent: newC };
    }
    return activeDiff;
  }, [activeDiff, activeRepo]);

  const workingChanges = useMemo(
    () =>
      activeRepo
        ? getWorkingChanges(activeRepo)
        : { unstaged: [], staged: [], hasAnyChanges: false },
    [activeRepo]
  );

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const { rows, maxLanes } = useMemo(
    () =>
      activeRepo
        ? buildCommitGraph(activeRepo, {
            searchQuery: deferredSearchQuery,
            soloBranches,
            hiddenBranches,
            hasWipChanges: workingChanges.hasAnyChanges,
            laneColors: effectivePalette.graphLanes,
          })
        : { rows: [], maxLanes: 1 },
    [
      activeRepo,
      deferredSearchQuery,
      soloBranches,
      hiddenBranches,
      workingChanges.hasAnyChanges,
      effectivePalette.graphLanes,
    ]
  );

  // Ensure selection stays valid when switching repos or after committing
  const effectiveSelectedId = useMemo(() => {
    if (!activeRepo) return null;
    if (selectedRowId === '__WIP__') {
      return '__WIP__';
    }
    if (selectedRowId && activeRepo.commits[selectedRowId]) {
      return selectedRowId;
    }
    return workingChanges.hasAnyChanges ? '__WIP__' : getHeadCommitId(activeRepo);
  }, [selectedRowId, workingChanges.hasAnyChanges, activeRepo]);

  const wipSummaryText = useMemo(() => {
    if (!activeRepo) return '';
    if (activeRepo.mergeState?.inProgress) {
      const rem = Object.values(activeRepo.mergeState.conflicts).filter((c) => !c.resolved).length;
      return `Merge in progress (${rem} conflict${rem === 1 ? '' : 's'} remaining)`;
    }
    const parts: string[] = [];
    if (workingChanges.staged.length > 0) parts.push(`${workingChanges.staged.length} staged`);
    if (workingChanges.unstaged.length > 0) parts.push(`${workingChanges.unstaged.length} unstaged`);
    return parts.length > 0 ? `Working directory · ${parts.join(', ')}` : 'Working directory clean';
  }, [activeRepo, workingChanges]);

  const appendTerminalLog = useCallback(
    (repoId: string, command: string, output: string, isError = false) => {
      const entry: TerminalEntry = {
        id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        command,
        output,
        isError,
        timestamp: Date.now(),
      };
      setTerminalLogs((prev) => ({
        ...prev,
        [repoId]: [...(prev[repoId] ?? []), entry],
      }));
    },
    []
  );

  const runNativeGit = useCallback(
    async (
      args: string[],
      successFallback: string,
      targetRepo: RepoState | undefined = activeRepo,
      silent = false
    ): Promise<boolean> => {
      if (!targetRepo || targetRepo.sourceMode !== 'native' || !targetRepo.localPath) return false;
      nativeBusyRef.current = true;
      setNativeBusy(true);
      try {
        const res = await runNativeGitCommand(targetRepo.localPath, args, true);
        const combinedOut = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
        appendTerminalLog(
          targetRepo.id,
          `git ${args.join(' ')}`,
          combinedOut || (res.ok ? successFallback : `Exited with code ${res.exitCode}`),
          !res.ok
        );
        if (res.snapshot) {
          const next = hydrateNativeRepo(res.snapshot, targetRepo, {
            name: settings.gitUserName,
            email: settings.gitUserEmail,
          });
          setRepos((prev) => prev.map((r) => (r.id === next.id ? next : r)));
        }
        if (!silent) {
          if (res.ok) {
            showToast(successFallback, true);
          } else {
            const firstErr = res.stderr.trim().split('\n')[0] || res.stdout.trim().split('\n')[0] || `git ${args[0]} failed`;
            showToast(firstErr, false);
          }
        }
        return res.ok;
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to run git ${args[0]}`;
        appendTerminalLog(targetRepo.id, `git ${args.join(' ')}`, msg, true);
        if (!silent) showToast(msg, false);
        return false;
      } finally {
        nativeBusyRef.current = false;
        setNativeBusy(false);
      }
    },
    [activeRepo, appendTerminalLog, settings.gitUserEmail, settings.gitUserName, showToast]
  );

  const refreshRepoById = useCallback(
    async (id: string, silent = false) => {
      const target = repos.find((r) => r.id === id);
      if (!target) return;
      if (target.sourceMode === 'native' && target.localPath) {
        nativeBusyRef.current = true;
        setNativeBusy(true);
        try {
          const snap = await openNativeRepoSnapshot(target.localPath);
          const next = hydrateNativeRepo(snap, target, {
            name: settings.gitUserName,
            email: settings.gitUserEmail,
          });
          setRepos((prev) => prev.map((r) => (r.id === next.id ? next : r)));
          if (!silent) showToast(`Reloaded '${next.name}' from disk`);
        } catch (err) {
          if (!silent) {
            showToast(err instanceof Error ? err.message : 'Unable to reload repository.', false);
          }
        } finally {
          nativeBusyRef.current = false;
          setNativeBusy(false);
        }
      } else {
        const res = fetchRemote(target);
        setRepos((prev) => prev.map((r) => (r.id === res.repo.id ? res.repo : r)));
        if (!silent && res.message) showToast(res.message, res.ok);
      }
    },
    [repos, settings.gitUserEmail, settings.gitUserName, showToast]
  );

  // Throttled auto-refresh of active native repository when window regains focus
  useEffect(() => {
    if (!isDesktop || !activeRepo || activeRepo.sourceMode !== 'native' || !activeRepo.localPath) return;
    const onFocus = () => {
      const now = Date.now();
      if (nativeBusyRef.current || now - lastFocusRefreshRef.current < 2000) return;
      lastFocusRefreshRef.current = now;
      refreshRepoById(activeRepo.id, true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [isDesktop, activeRepo, refreshRepoById]);

  const upsertAndSelectNativeRepo = useCallback(
    (nextRepo: RepoState, toastMsg: string) => {
      if (nextRepo.sourceMode === 'native' && nextRepo.localPath) {
        setRecentRepos(recordRecentLocalRepo(nextRepo.name, nextRepo.localPath));
      }
      setRepos((prev) => {
        const exists = prev.some((r) => r.id === nextRepo.id);
        return exists ? prev.map((r) => (r.id === nextRepo.id ? nextRepo : r)) : [nextRepo, ...prev];
      });
      setActiveRepoId(nextRepo.id);
      setSelectedRowId('__WIP__');
      setSelectedPrId(null);
      setSelectedStashId(null);
      setActiveDiff(null);
      setSnapshotTarget(null);
      setFileHistoryState(null);
      setConflictViewPath(null);
      setSettingsView((prev) => (prev.open ? { ...prev, open: false } : prev));
      showToast(toastMsg);
    },
    [showToast]
  );

  const handleOpenNativePath = useCallback(
    async (localPath: string) => {
      const snap = await openNativeRepoSnapshot(localPath);
      const existing = repos.find((r) => r.localPath === snap.path);
      const hydrated = hydrateNativeRepo(snap, existing, {
        name: settings.gitUserName,
        email: settings.gitUserEmail,
      });
      upsertAndSelectNativeRepo(hydrated, `Opened local repository '${hydrated.name}'`);
    },
    [repos, settings.gitUserEmail, settings.gitUserName, upsertAndSelectNativeRepo]
  );

  const handleCloneNativeRepo = useCallback(
    async (
      remoteUrl: string,
      destDir: string,
      options?: { shallow?: boolean; sparse?: boolean }
    ) => {
      const snap = await cloneNativeRepoSnapshot(remoteUrl, destDir, options);
      const hydrated = hydrateNativeRepo(snap, null, {
        name: settings.gitUserName,
        email: settings.gitUserEmail,
      });
      upsertAndSelectNativeRepo(hydrated, `Cloned '${hydrated.name}' to ${hydrated.localPath}`);
    },
    [settings.gitUserEmail, settings.gitUserName, upsertAndSelectNativeRepo]
  );

  const handleInitNativeRepo = useCallback(
    async (destDir: string, defaultBranch?: string) => {
      const snap = await initNativeRepoSnapshot(destDir, defaultBranch);
      const hydrated = hydrateNativeRepo(snap, null, {
        name: settings.gitUserName,
        email: settings.gitUserEmail,
      });
      upsertAndSelectNativeRepo(hydrated, `Initialized local Git repository at ${hydrated.localPath}`);
    },
    [settings.gitUserEmail, settings.gitUserName, upsertAndSelectNativeRepo]
  );

  // Unified Git action dispatchers (Native Desktop Git vs Web Sandbox Engine)
  const isNativeActive = Boolean(activeRepo && activeRepo.sourceMode === 'native' && activeRepo.localPath);
  const isUnbornNativeRepo = Boolean(
    isNativeActive &&
      activeRepo &&
      Object.values(activeRepo.commits).every((c) => c.shortId === 'unborn')
  );

  const doFetch = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) {
      const args = settings.pruneOnFetch ? ['fetch', '--all', '--prune'] : ['fetch', '--all'];
      void runNativeGit(args, 'Fetched all remotes');
    } else {
      applyResult(fetchRemote(activeRepo));
    }
  }, [isNativeActive, settings.pruneOnFetch, runNativeGit, applyResult, activeRepo]);

  const doPull = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) {
      const args =
        settings.pullStrategy === 'rebase'
          ? ['pull', '--rebase']
          : settings.pullStrategy === 'ff-only'
            ? ['pull', '--ff-only']
            : ['pull'];
      void runNativeGit(args, 'Pulled latest changes from upstream');
    } else {
      applyResult(pullBranch(activeRepo));
    }
  }, [isNativeActive, settings.pullStrategy, runNativeGit, applyResult, activeRepo]);

  const doPush = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) {
      const br = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
      const hasUpstream = br ? Boolean(activeRepo.branches[br]?.upstream) : true;
      const args = br && !hasUpstream ? ['push', '-u', 'origin', br] : ['push'];
      void runNativeGit(args, br ? `Pushed '${br}' to remote` : 'Pushed to remote');
    } else {
      applyResult(pushBranch(activeRepo));
    }
  }, [isNativeActive, activeRepo, runNativeGit, applyResult]);

  const doStageFile = useCallback(
    (p: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['add', '--', p], `Staged ${p}`);
      else applyResult(stageFile(activeRepo, p));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doUnstageFile = useCallback(
    (p: string) => {
      if (!activeRepo) return;
      if (isNativeActive) {
        const args = isUnbornNativeRepo ? ['rm', '--cached', '--', p] : ['reset', 'HEAD', '--', p];
        void runNativeGit(args, `Unstaged ${p}`);
      } else {
        applyResult(unstageFile(activeRepo, p));
      }
    },
    [isNativeActive, isUnbornNativeRepo, runNativeGit, applyResult, activeRepo]
  );

  const doStageAll = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) void runNativeGit(['add', '-A'], 'Staged all working changes');
    else applyResult(stageAll(activeRepo));
  }, [isNativeActive, runNativeGit, applyResult, activeRepo]);

  const doUnstageAll = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) {
      const args = isUnbornNativeRepo ? ['rm', '--cached', '-r', '.'] : ['reset', 'HEAD'];
      void runNativeGit(args, 'Unstaged all files');
    } else {
      applyResult(unstageAll(activeRepo));
    }
  }, [isNativeActive, isUnbornNativeRepo, runNativeGit, applyResult, activeRepo]);

  const doWriteWorkingFile = useCallback(
    async (p: string, content: string, isCreate = false) => {
      if (!activeRepo) return;
      if (isNativeActive && activeRepo.localPath) {
        setNativeBusy(true);
        try {
          const snap = await writeNativeWorkingFile(activeRepo.localPath, p, content);
          const next = hydrateNativeRepo(snap, activeRepo, {
            name: settings.gitUserName,
            email: settings.gitUserEmail,
          });
          updateActiveRepo(next);
          showToast(isCreate ? `Created ${p} on disk` : `Saved ${p} to disk`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : `Unable to write ${p}`, false);
        } finally {
          setNativeBusy(false);
        }
      } else {
        applyResult(isCreate ? createWorkingFile(activeRepo, p, content) : editWorkingFile(activeRepo, p, content));
      }
    },
    [isNativeActive, activeRepo, settings.gitUserEmail, settings.gitUserName, updateActiveRepo, showToast, applyResult]
  );

  const doDeleteWorkingFile = useCallback(
    async (p: string) => {
      if (!activeRepo) return;
      if (isNativeActive && activeRepo.localPath) {
        setNativeBusy(true);
        try {
          const snap = await deleteNativeWorkingFile(activeRepo.localPath, p);
          const next = hydrateNativeRepo(snap, activeRepo, {
            name: settings.gitUserName,
            email: settings.gitUserEmail,
          });
          updateActiveRepo(next);
          showToast(`Deleted ${p} from disk`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : `Unable to delete ${p}`, false);
        } finally {
          setNativeBusy(false);
        }
      } else {
        applyResult(deleteWorkingFile(activeRepo, p));
      }
    },
    [isNativeActive, activeRepo, settings.gitUserEmail, settings.gitUserName, updateActiveRepo, showToast, applyResult]
  );

  const doDiscardFile = useCallback(
    (p: string) => {
      if (!activeRepo) return;
      if (isNativeActive) {
        const isTracked = Object.prototype.hasOwnProperty.call(activeRepo.stagingIndex, p);
        if (isTracked) {
          void runNativeGit(['checkout', '--', p], `Discarded changes in ${p}`);
        } else {
          void doDeleteWorkingFile(p);
        }
      } else {
        applyResult(discardFile(activeRepo, p));
      }
    },
    [isNativeActive, runNativeGit, doDeleteWorkingFile, applyResult, activeRepo]
  );

  const doCommit = useCallback(
    (summary: string, body: string, amend: boolean, autoStage: boolean): boolean => {
      if (!activeRepo) return false;
      if (isNativeActive) {
        if (!summary.trim()) {
          showToast('Commit summary cannot be empty.', false);
          return false;
        }
        const msg = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim();
        const commitArgs = ['commit'];
        if (amend) commitArgs.push('--amend');
        if (settings.gpgSignCommits) commitArgs.push('-S');
        commitArgs.push('-m', msg);
        void (async () => {
          if (autoStage) {
            const stagedOk = await runNativeGit(['add', '-A'], 'Staged all changes', activeRepo, true);
            if (!stagedOk) return;
          }
          const committed = await runNativeGit(
            commitArgs,
            amend ? 'Amended HEAD commit' : `Committed: ${summary.trim()}`
          );
          if (committed) {
            setActiveDiff(null);
          }
        })();
        return true;
      }
      const ok = applyResult(createCommit(activeRepo, summary, body, { amend, autoStage }));
      if (ok) {
        setActiveDiff(null);
      }
      return ok;
    },
    [isNativeActive, settings.gpgSignCommits, runNativeGit, showToast, applyResult, activeRepo]
  );

  const doCheckoutBranch = useCallback(
    (name: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['checkout', name], `Checked out '${name}'`);
      else applyResult(checkoutBranch(activeRepo, name));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doCheckoutCommit = useCallback(
    (sha: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['checkout', sha], `Checked out ${sha.slice(0, 7)}`);
      else applyResult(checkoutCommit(activeRepo, sha));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doMergeBranch = useCallback(
    (src: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['merge', src], `Merged '${src}'`);
      else applyResult(mergeBranch(activeRepo, src));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doAbortMerge = useCallback(() => {
    if (!activeRepo) return;
    if (isNativeActive) {
      void runNativeGit(['merge', '--abort'], 'Aborted merge');
    } else {
      applyResult(abortMerge(activeRepo));
    }
    setConflictViewPath(null);
  }, [isNativeActive, runNativeGit, applyResult, activeRepo]);

  const doRebaseBranch = useCallback(
    (onto: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['rebase', onto], `Rebased onto '${onto}'`);
      else applyResult(rebaseOnto(activeRepo, onto));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doDeleteBranch = useCallback(
    (name: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['branch', '-d', name], `Deleted branch '${name}'`);
      else applyResult(deleteBranch(activeRepo, name));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doCherryPick = useCallback(
    (sha: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['cherry-pick', sha], `Cherry-picked ${sha.slice(0, 7)}`);
      else applyResult(cherryPickCommit(activeRepo, sha));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doRevertCommit = useCallback(
    (sha: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['revert', '--no-edit', sha], `Reverted ${sha.slice(0, 7)}`);
      else applyResult(revertCommit(activeRepo, sha));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doResetToCommit = useCallback(
    (sha: string, mode: 'soft' | 'mixed' | 'hard') => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['reset', `--${mode}`, sha], `Reset (${mode}) to ${sha.slice(0, 7)}`);
      else applyResult(resetBranch(activeRepo, sha, mode));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doDeleteTag = useCallback(
    (name: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['tag', '-d', name], `Deleted tag '${name}'`);
      else applyResult(deleteTag(activeRepo, name));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doApplyStash = useCallback(
    (id: string, pop: boolean) => {
      if (!activeRepo) return;
      if (isNativeActive) {
        const sub = pop ? 'pop' : 'apply';
        void runNativeGit(['stash', sub, id], `${pop ? 'Popped' : 'Applied'} ${id}`);
      } else {
        applyResult(applyStash(activeRepo, id, pop));
      }
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  const doDropStash = useCallback(
    (id: string) => {
      if (!activeRepo) return;
      if (isNativeActive) void runNativeGit(['stash', 'drop', id], `Dropped ${id}`);
      else applyResult(dropStash(activeRepo, id));
    },
    [isNativeActive, runNativeGit, applyResult, activeRepo]
  );

  // Handlers
  const handleSelectRepo = (id: string) => {
    setActiveRepoId(id);
    setSelectedRowId('__WIP__');
    setSelectedPrId(null);
    setSelectedStashId(null);
    setActiveDiff(null);
    setSnapshotTarget(null);
    setFileHistoryState(null);
    setConflictViewPath(null);
    setSoloBranches(new Set());
    setHiddenBranches(new Set());
    setSearchQuery('');
    setSettingsView((prev) => (prev.open ? { ...prev, open: false } : prev));
  };

  const handleCloseRepo = (id: string) => {
    const next = repos.filter((r) => r.id !== id);
    setRepos(next);
    if (next.length === 0) {
      setActiveRepoId('');
      setActiveDiff(null);
      setSnapshotTarget(null);
      setFileHistoryState(null);
      setConflictViewPath(null);
      setTerminalOpen(false);
    } else if (activeRepoId === id) {
      handleSelectRepo(next[0].id);
    }
  };

  const handleCloseOtherRepos = (keepId: string) => {
    const keep = repos.find((r) => r.id === keepId);
    if (!keep) return;
    setRepos([keep]);
    if (activeRepoId !== keepId) {
      handleSelectRepo(keepId);
    }
  };

  const handleSelectRow = (id: string) => {
    setSelectedRowId(id);
    setSelectedPrId(null);
    setSelectedStashId(null);
    setActiveDiff(null);
    setSnapshotTarget(null);
    setFileHistoryState(null);
    setConflictViewPath(null);

    // Lazily hydrate real commit file contents when inspecting a historical commit on disk
    if (
      activeRepo &&
      id !== '__WIP__' &&
      activeRepo.sourceMode === 'native' &&
      activeRepo.localPath &&
      activeRepo.commits[id]
    ) {
      const repoPath = activeRepo.localPath;
      const repoId = activeRepo.id;
      void getNativeCommitChanges(repoPath, id)
        .then((changes) => {
          if (changes.length === 0) return;
          setRepos((prev) =>
            prev.map((r) => {
              if (r.id !== repoId || !r.commits[id]) return r;
              const targetCommit = r.commits[id];
              const parentId = targetCommit.parents[0];
              const updatedCommits = { ...r.commits };
              const nextFiles = { ...targetCommit.files };
              const parentFiles = parentId && updatedCommits[parentId]
                ? { ...updatedCommits[parentId].files }
                : null;
              for (const ch of changes) {
                if (ch.status === 'deleted') {
                  delete nextFiles[ch.path];
                } else {
                  nextFiles[ch.path] = ch.newContent;
                }
                if (parentFiles) {
                  if (ch.status === 'added') {
                    delete parentFiles[ch.path];
                  } else {
                    parentFiles[ch.path] = ch.oldContent;
                  }
                }
              }
              updatedCommits[id] = { ...targetCommit, files: nextFiles };
              if (parentId && parentFiles && updatedCommits[parentId]) {
                updatedCommits[parentId] = { ...updatedCommits[parentId], files: parentFiles };
              }
              return { ...r, commits: updatedCommits };
            })
          );
        })
        .catch(() => {});
    }
  };

  const openSnapshot = useCallback((target: SnapshotRefTarget) => {
    setSettingsView((prev) => (prev.open ? { ...prev, open: false } : prev));
    setConflictViewPath(null);
    setActiveDiff(null);
    setFileHistoryState(null);
    setSnapshotTarget(target);
  }, []);

  const openFileHistory = useCallback(
    (path: string, commitId?: string | null, returnToSnapshot?: SnapshotRefTarget | null) => {
      setSettingsView((prev) => (prev.open ? { ...prev, open: false } : prev));
      setConflictViewPath(null);
      setActiveDiff(null);
      setSnapshotTarget(null);
      setFileHistoryState({ path, commitId: commitId ?? null, returnToSnapshot: returnToSnapshot ?? null });
    },
    []
  );

  const handleCopyText = useCallback(
    (value: string, label: string) => {
      navigator.clipboard?.writeText(value).catch(() => {});
      showToast(`Copied ${label}`);
    },
    [showToast]
  );

  const handleCopySha = (sha: string) => {
    handleCopyText(sha, `commit SHA ${sha.slice(0, 7)}`);
  };

  const handleTerminalCommand = (cmd: string) => {
    if (!activeRepo) return;
    if (isNativeActive && activeRepo.localPath) {
      const tokens = tokenizeShellArgs(cmd.trim());
      if (tokens.length === 0) return;
      const gitArgs = tokens[0].toLowerCase() === 'git' ? tokens.slice(1) : tokens;
      if (gitArgs.length === 0) {
        appendTerminalLog(activeRepo.id, cmd, 'Specify a git subcommand (e.g. git status, git log -5).', true);
        return;
      }
      void runNativeGit(gitArgs, `Ran git ${gitArgs[0]}`, activeRepo, true);
      return;
    }

    const res = runGitCommand(activeRepo, cmd);
    applyResult(res, true);
    appendTerminalLog(activeRepo.id, cmd, res.message, !res.ok);
  };

  const handlePromptConfirm = (value: string) => {
    if (!promptConfig || !activeRepo) return;
    if (promptConfig.kind === 'branch') {
      if (isNativeActive) {
        const args = promptConfig.commitId
          ? ['checkout', '-b', value, promptConfig.commitId]
          : ['checkout', '-b', value];
        void runNativeGit(args, `Created and checked out '${value}'`);
      } else {
        applyResult(createBranch(activeRepo, value, promptConfig.commitId, true));
      }
    } else if (promptConfig.kind === 'tag') {
      const targetId = promptConfig.commitId ?? getHeadCommitId(activeRepo);
      if (targetId) {
        if (isNativeActive) void runNativeGit(['tag', value, targetId], `Created tag '${value}'`);
        else applyResult(createTag(activeRepo, value, targetId));
      }
    } else if (promptConfig.kind === 'stash') {
      if (isNativeActive) {
        const args = value.trim() ? ['stash', 'push', '-u', '-m', value.trim()] : ['stash', 'push', '-u'];
        void runNativeGit(args, 'Stashed working changes');
      } else {
        applyResult(stashChanges(activeRepo, value));
      }
    } else if (promptConfig.kind === 'rename-branch' && promptConfig.branchName) {
      if (isNativeActive) {
        void runNativeGit(['branch', '-m', promptConfig.branchName, value], `Renamed '${promptConfig.branchName}' to '${value}'`);
      } else {
        applyResult(renameBranch(activeRepo, promptConfig.branchName, value));
      }
    } else if (promptConfig.kind === 'edit-commit' && promptConfig.commitId) {
      if (isNativeActive) {
        const headId = getHeadCommitId(activeRepo);
        if (promptConfig.commitId === headId) {
          void runNativeGit(['commit', '--amend', '-m', value], 'Updated HEAD commit message');
        } else {
          showToast('Editing older commits in native mode requires Interactive Rebase.', false);
        }
      } else {
        applyResult(editCommitMessage(activeRepo, promptConfig.commitId, value));
      }
    }
  };

  const openBranchPrompt = (commitId?: string) => {
    const refLabel = commitId ? `Base commit: ${commitId.slice(0, 7)}` : `From current HEAD`;
    setPromptConfig({
      kind: 'branch',
      title: 'Create New Branch',
      subtitle: refLabel,
      placeholder: 'feat/my-new-feature',
      confirmLabel: 'Create & Checkout',
      commitId,
    });
  };

  const openTagPrompt = (commitId: string) => {
    setPromptConfig({
      kind: 'tag',
      title: 'Create Tag',
      subtitle: `Target commit: ${commitId.slice(0, 7)}`,
      placeholder: 'v1.4.0',
      confirmLabel: 'Create Tag',
      commitId,
    });
  };

  const openStashPrompt = () => {
    setPromptConfig({
      kind: 'stash',
      title: 'Stash Working Changes',
      subtitle: 'Optional description for this stash entry',
      placeholder: 'WIP: experiment on parser',
      confirmLabel: 'Stash Changes',
    });
  };

  const openRenameBranchPrompt = (branchName: string) => {
    setPromptConfig({
      kind: 'rename-branch',
      title: `Rename Branch '${branchName}'`,
      subtitle: 'Enter the new local branch name',
      placeholder: branchName,
      confirmLabel: 'Rename Branch',
      branchName,
      defaultValue: branchName,
    });
  };

  const openEditCommitPrompt = (commitId: string) => {
    if (!activeRepo) return;
    const c = activeRepo.commits[commitId];
    if (!c) return;
    setPromptConfig({
      kind: 'edit-commit',
      title: 'Edit Commit Message',
      subtitle: `Commit ${c.shortId}`,
      placeholder: 'Update commit summary...',
      confirmLabel: 'Save Message',
      commitId,
      defaultValue: c.summary,
    });
  };

  // Command Palette actions
  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const activeBranch = activeRepo?.head.type === 'branch' ? activeRepo.head.ref : null;
    const base: PaletteCommand[] = [
      {
        id: 'cmd-repo-modal',
        label: 'Open, Clone, or Create Repository...',
        group: 'Workspace',
        action: () => openRepoModal('open'),
      },
      {
        id: 'cmd-theme',
        label: isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        group: 'View',
        action: () => updateSettings({ theme: isDark ? 'light' : 'dark' }),
      },
      {
        id: 'cmd-appearance-studio',
        label: 'Appearance & Theme Studio (Customize Palette / Templates)',
        group: 'Preferences',
        action: () => openSettings('ui'),
      },
      {
        id: 'cmd-preferences',
        label: 'Open Preferences / Settings (⌘,)',
        group: 'Preferences',
        action: () => openSettings('general'),
      },
      {
        id: 'cmd-integrations',
        label: 'Integrations: GitHub, GitLab & Bitbucket',
        group: 'Preferences',
        action: () => openSettings('integrations', 'github'),
      },
      {
        id: 'cmd-ai-settings',
        label: 'Integrations: Configure AI Commit & Merge Advisor',
        group: 'Preferences',
        action: () => openSettings('integrations', 'ai'),
      },
      {
        id: 'cmd-desktop-tauri',
        label: 'Desktop App (Tauri) & Release Info',
        group: 'Preferences',
        action: () => openSettings('desktop'),
      },
    ];

    if (activeRepo) {
      base.unshift(
        ...(isNativeActive
          ? [
              {
                id: 'cmd-reload-disk',
                label: 'Reload local repository from disk',
                detail: activeRepo.localPath,
                group: 'Workspace',
                action: () => void refreshRepoById(activeRepo.id, false),
              },
            ]
          : []),
        {
          id: 'cmd-fetch',
          label: 'Fetch from origin',
          group: 'Remote',
          action: doFetch,
        },
        {
          id: 'cmd-pull',
          label: 'Pull upstream branch',
          group: 'Remote',
          action: doPull,
        },
        {
          id: 'cmd-push',
          label: 'Push current branch to origin',
          group: 'Remote',
          action: doPush,
        },
        {
          id: 'cmd-new-branch',
          label: 'Create new branch...',
          group: 'Branch',
          action: () => openBranchPrompt(),
        },
        {
          id: 'cmd-stage-all',
          label: 'Stage all uncommitted files',
          group: 'Staging',
          action: doStageAll,
        },
        {
          id: 'cmd-unstage-all',
          label: 'Unstage all files',
          group: 'Staging',
          action: doUnstageAll,
        },
        {
          id: 'cmd-stash',
          label: 'Stash uncommitted changes...',
          group: 'Stash',
          action: () => openStashPrompt(),
        },
        ...(!isNativeActive
          ? [
              {
                id: 'cmd-undo',
                label: 'Undo last Git operation',
                detail: activeRepo.undoStack[activeRepo.undoStack.length - 1]?.label,
                group: 'History',
                action: () => applyResult(undoAction(activeRepo)),
              },
              {
                id: 'cmd-redo',
                label: 'Redo Git operation',
                group: 'History',
                action: () => applyResult(redoAction(activeRepo)),
              },
            ]
          : []),
        {
          id: 'cmd-terminal',
          label: terminalOpen ? 'Hide Git Terminal' : 'Open Git Terminal',
          group: 'View',
          action: () => setTerminalOpen((v) => !v),
        }
      );

      for (const r of repos) {
        if (r.id !== activeRepo.id) {
          base.push({
            id: `switch-repo-${r.id}`,
            label: `Switch Tab: ${r.name}`,
            detail: r.sourceMode === 'native' ? 'Local Disk' : 'Sandbox',
            group: 'Open Tabs',
            action: () => handleSelectRepo(r.id),
          });
        }
      }

      for (const br of Object.keys(activeRepo.branches)) {
        if (br !== activeBranch) {
          base.push({
            id: `co-${br}`,
            label: `Checkout ${br}`,
            group: 'Checkout Branch',
            action: () => doCheckoutBranch(br),
          });
          if (activeBranch) {
            base.push({
              id: `mg-${br}`,
              label: `Merge ${br} into ${activeBranch}`,
              group: 'Merge Branch',
              action: () => doMergeBranch(br),
            });
          }
        }
      }

      for (const br of Object.keys(activeRepo.branches)) {
        base.push({
          id: `snap-br-${br}`,
          label: `Preview System Snapshot: ${br}`,
          group: 'System Snapshot Preview',
          action: () => openSnapshot({ kind: 'branch', name: br }),
        });
      }

      for (const tg of Object.keys(activeRepo.tags)) {
        base.push({
          id: `snap-tag-${tg}`,
          label: `Preview System Snapshot: tag ${tg}`,
          group: 'System Snapshot Preview',
          action: () => openSnapshot({ kind: 'tag', name: tg }),
        });
      }

      for (const fp of getAllRepoFilePaths(activeRepo).slice(0, 12)) {
        base.push({
          id: `fh-${fp}`,
          label: `File History: ${fp}`,
          group: 'Single File History',
          action: () => openFileHistory(fp),
        });
      }
    }

    for (const tpl of [...BUILT_IN_TEMPLATES, ...settings.customTemplates]) {
      base.push({
        id: `tpl-${tpl.id}`,
        label: `Apply Theme Template: ${tpl.name}`,
        detail: tpl.id === activeTemplate.id ? 'Active' : undefined,
        group: 'Appearance Templates',
        action: () => {
          updateSettings({
            activeTemplateId: tpl.id,
            darkPaletteOverrides: {},
            lightPaletteOverrides: {},
          });
          showToast(`Applied "${tpl.name}" appearance template`);
        },
      });
    }

    return base;
  }, [
    activeRepo,
    repos,
    isNativeActive,
    activeTemplate.id,
    applyResult,
    doFetch,
    doPull,
    doPush,
    doStageAll,
    doUnstageAll,
    doCheckoutBranch,
    doMergeBranch,
    refreshRepoById,
    isDark,
    terminalOpen,
    settings.customTemplates,
    showToast,
    updateSettings,
    openRepoModal,
    openSettings,
    openSnapshot,
    openFileHistory,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Top Multi-Repo Tab Bar + Git Action Bar */}
      <TopToolbar
        repos={repos}
        activeRepo={activeRepo}
        onSelectRepo={handleSelectRepo}
        onCloseRepo={handleCloseRepo}
        onCloseOtherRepos={handleCloseOtherRepos}
        onRefreshRepo={(id) => void refreshRepoById(id, false)}
        onCopyRepoPath={(r) =>
          handleCopyText(r.localPath || r.remoteUrl, r.localPath ? 'local path' : 'remote URL')
        }
        onOpenRepoModal={() => openRepoModal('open')}
        onOpenIntegrations={() => openSettings('integrations', 'github')}
        settingsOpen={settingsView.open}
        onOpenSettings={() =>
          setSettingsView((prev) =>
            prev.open ? { ...prev, open: false } : { open: true, tab: 'general' }
          )
        }
        onUndo={() => activeRepo && applyResult(undoAction(activeRepo))}
        onRedo={() => activeRepo && applyResult(redoAction(activeRepo))}
        onFetch={doFetch}
        onPull={doPull}
        onPush={doPush}
        onNewBranch={() => openBranchPrompt()}
        onStash={openStashPrompt}
        onPopStash={() => {
          if (activeRepo?.stashes[0]) {
            doApplyStash(activeRepo.stashes[0].id, true);
          }
        }}
        onOpenPalette={() => setPaletteOpen(true)}
        terminalOpen={terminalOpen}
        onToggleTerminal={() => setTerminalOpen((v) => !v)}
        isDark={isDark}
        onToggleTheme={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        hasWipChanges={workingChanges.hasAnyChanges}
        snapshotOpen={Boolean(snapshotTarget)}
        nativeBusy={nativeBusy}
        onToggleSnapshot={() => {
          if (!activeRepo) return;
          if (snapshotTarget) {
            setSnapshotTarget(null);
          } else if (activeRepo.head.type === 'branch') {
            openSnapshot({ kind: 'branch', name: activeRepo.head.ref });
          } else {
            openSnapshot({ kind: 'commit', commitId: activeRepo.head.commitId });
          }
        }}
      />

      {/* Full-Viewport Preferences View OR Welcome New Tab OR Main 3-Pane Git Workbench */}
      {settingsView.open ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <PanelErrorBoundary
            onReset={() => setSettingsView((prev) => ({ ...prev, open: false }))}
          >
            <SettingsView
              key={`${settingsView.tab}-${settingsView.integrationSubTab ?? ''}`}
              initialTab={settingsView.tab}
              initialIntegrationSubTab={settingsView.integrationSubTab}
              activeRepoName={activeRepo?.name ?? 'No repository open'}
              isDesktop={isDesktop}
              defaultCloneDir={
                desktopHomeDir && settings.defaultCloneDir === '~/Projects'
                  ? `${desktopHomeDir}/Projects`
                  : settings.defaultCloneDir
              }
              settings={settings}
              onUpdateSettings={updateSettings}
              onResetSettings={() => {
                updateSettings(DEFAULT_SETTINGS);
                showToast('Restored default preferences');
              }}
              onCloneNativeRepo={handleCloneNativeRepo}
              onClonedRepo={(newRepo) => {
                setRepos((prev) => [...prev, newRepo]);
                handleSelectRepo(newRepo.id);
              }}
              onNotify={showToast}
              onExit={() => setSettingsView((prev) => ({ ...prev, open: false }))}
            />
          </PanelErrorBoundary>
        </div>
      ) : !activeRepo ? (
        <WelcomeView
          isDesktop={isDesktop}
          recentRepos={recentRepos}
          onOpenModal={(tab) => openRepoModal(tab)}
          onOpenRecentPath={handleOpenNativePath}
          onRemoveRecentPath={(p) => setRecentRepos(removeRecentLocalRepo(p))}
          onOpenIntegrations={(prov) => openSettings('integrations', prov)}
        />
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Sidebar */}
          <RepoSidebar
            repo={activeRepo}
            soloBranches={soloBranches}
            hiddenBranches={hiddenBranches}
            selectedPrId={selectedPrId}
            selectedStashId={selectedStashId}
            onCheckoutBranch={doCheckoutBranch}
            onCheckoutCommit={doCheckoutCommit}
            onCreateBranch={(fromCommitId) => openBranchPrompt(fromCommitId)}
            onCreateTagAt={(sha) => openTagPrompt(sha)}
            onRenameBranch={(oldName) => openRenameBranchPrompt(oldName)}
            onMergeBranch={doMergeBranch}
            onRebaseBranch={doRebaseBranch}
            onDeleteBranch={doDeleteBranch}
            onResetToCommit={doResetToCommit}
            onEditCommitMessage={(sha) => openEditCommitPrompt(sha)}
            onRevertCommit={doRevertCommit}
            onPull={doPull}
            onPush={doPush}
            onToggleSoloBranch={(refName) => {
              setSoloBranches((prev) => {
                const next = new Set(prev);
                if (next.has(refName)) next.delete(refName);
                else next.add(refName);
                return next;
              });
            }}
            onToggleHideBranch={(refName) => {
              setHiddenBranches((prev) => {
                const next = new Set(prev);
                if (next.has(refName)) next.delete(refName);
                else next.add(refName);
                return next;
              });
            }}
            onClearVisibilityFilters={() => {
              setSoloBranches(new Set());
              setHiddenBranches(new Set());
            }}
            onSelectCommit={(sha) => handleSelectRow(sha)}
            onBrowseSnapshot={openSnapshot}
            onDeleteTag={doDeleteTag}
            onSelectStash={(id) => {
              setSelectedStashId(id);
              setSelectedPrId(null);
              setActiveDiff(null);
              setSnapshotTarget(null);
              setFileHistoryState(null);
              setConflictViewPath(null);
            }}
            onPopStash={(id) => {
              doApplyStash(id, true);
              setSelectedStashId(null);
            }}
            onApplyStash={(id) => doApplyStash(id, false)}
            onDropStash={(id) => {
              doDropStash(id);
              setSelectedStashId(null);
            }}
            onSelectPr={(prId) => {
              setSelectedPrId(prId);
              setSelectedStashId(null);
              setActiveDiff(null);
              setSnapshotTarget(null);
              setFileHistoryState(null);
              setConflictViewPath(null);
            }}
            onCopyText={handleCopyText}
            onFetch={doFetch}
          />

          {/* Center Pane (Commit Graph OR Diff Viewer OR 3-Way Merge Tool + Optional Bottom Terminal) */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {conflictViewPath && activeRepo.mergeState?.inProgress ? (
                <Suspense fallback={<LazyPanelFallback />}>
                  <ConflictResolver
                    mergeState={activeRepo.mergeState}
                    activePath={conflictViewPath}
                    aiBackend={settings.aiBackend}
                    defaultShowBase={settings.showBaseInThreeWay}
                    codeFontSize={settings.diffFontSize}
                    onSelectPath={(p) => setConflictViewPath(p)}
                    onChooseBlock={(path, blockId, choice) =>
                      updateActiveRepo(updateConflictBlockChoice(activeRepo, path, blockId, choice))
                    }
                    onChooseAllBlocks={(path, choice) =>
                      updateActiveRepo(updateAllConflictBlocksChoice(activeRepo, path, choice))
                    }
                    onEditOutput={(path, content) =>
                      updateActiveRepo(updateConflictManualText(activeRepo, path, content))
                    }
                    onMarkResolved={(path) => applyResult(markConflictResolved(activeRepo, path))}
                    onCompleteMerge={() => {
                      const summary = `Merge branch '${activeRepo.mergeState!.sourceBranch}' into ${activeRepo.mergeState!.targetBranch}`;
                      applyResult(createCommit(activeRepo, summary, '', { amend: false, autoStage: false }));
                      setConflictViewPath(null);
                    }}
                    onAbortMerge={doAbortMerge}
                    onClose={() => setConflictViewPath(null)}
                  />
                </Suspense>
              ) : fileHistoryState ? (
                <Suspense fallback={<LazyPanelFallback />}>
                  <FileHistoryView
                    repo={activeRepo}
                    filePath={fileHistoryState.path}
                    initialCommitId={fileHistoryState.commitId ?? null}
                    backToSnapshotLabel={
                      fileHistoryState.returnToSnapshot
                        ? `Snapshot: ${formatSnapshotLabel(activeRepo, fileHistoryState.returnToSnapshot)}`
                        : null
                    }
                    aiBackend={settings.aiBackend}
                    diffFontSize={settings.diffFontSize}
                    diffLineWrap={settings.diffLineWrap}
                    dateFormat={settings.dateFormat}
                    onChangeFile={(p) =>
                      setFileHistoryState((prev) => (prev ? { ...prev, path: p } : { path: p }))
                    }
                    onSelectCommitInGraph={(sha) => handleSelectRow(sha)}
                    onRestoreVersion={(p, content, shortSha) => {
                      void doWriteWorkingFile(p, content, false);
                      setSelectedRowId('__WIP__');
                      showToast(`Restored '${p}' to commit ${shortSha} in working tree`);
                    }}
                    onNotify={showToast}
                    onBackToSnapshot={
                      fileHistoryState.returnToSnapshot
                        ? () => {
                            const snap = fileHistoryState.returnToSnapshot!;
                            setFileHistoryState(null);
                            setSnapshotTarget(snap);
                          }
                        : undefined
                    }
                    onClose={() => setFileHistoryState(null)}
                  />
                </Suspense>
              ) : snapshotTarget ? (
                <RepoSnapshotView
                  repo={activeRepo}
                  target={snapshotTarget}
                  diffFontSize={settings.diffFontSize}
                  diffLineWrap={settings.diffLineWrap}
                  dateFormat={settings.dateFormat}
                  onChangeTarget={(next) => setSnapshotTarget(next)}
                  onOpenFileHistory={(fp, cid) => openFileHistory(fp, cid, snapshotTarget)}
                  onCheckoutTarget={(t) => {
                    if (t.kind === 'branch') {
                      doCheckoutBranch(t.name);
                    } else if (t.kind === 'remote') {
                      doCheckoutBranch(t.fullName);
                    } else if (t.kind === 'tag') {
                      const tagObj = activeRepo.tags[t.name];
                      if (tagObj) doCheckoutCommit(tagObj.commitId);
                    } else if (t.kind === 'commit') {
                      doCheckoutCommit(t.commitId);
                    }
                  }}
                  onCreateBranchAt={(sha) => openBranchPrompt(sha)}
                  onRestoreFileToWorking={(fp, content, stageLabel) => {
                    void doWriteWorkingFile(fp, content, false);
                    setSelectedRowId('__WIP__');
                    showToast(`Restored '${fp}' from ${stageLabel} into working tree`);
                  }}
                  onNotify={showToast}
                  onClose={() => setSnapshotTarget(null)}
                />
              ) : syncedDiff ? (
                <DiffViewer
                  request={syncedDiff}
                  defaultDiffMode={settings.defaultDiffMode}
                  diffFontSize={settings.diffFontSize}
                  diffLineWrap={settings.diffLineWrap}
                  onClose={() => setActiveDiff(null)}
                  onOpenFileHistory={(fp) => openFileHistory(fp)}
                  onStageFile={doStageFile}
                  onUnstageFile={doUnstageFile}
                  onStageHunk={(p, idx) => applyResult(stageHunk(activeRepo, p, idx))}
                  onUnstageHunk={(p, idx) => applyResult(unstageHunk(activeRepo, p, idx))}
                  onDiscardHunk={(p, idx) => applyResult(discardHunk(activeRepo, p, idx))}
                  onSaveWorkingFile={(p, content) => {
                    void doWriteWorkingFile(p, content, false);
                    setSelectedRowId('__WIP__');
                  }}
                />
              ) : (
                <CommitGraph
                  repo={activeRepo}
                  rows={rows}
                  maxLanes={maxLanes}
                  selectedId={effectiveSelectedId}
                  wipSummaryText={wipSummaryText}
                  rowHeight={settings.graphRowHeight}
                  showAuthorColumn={settings.showAuthorColumn}
                  dateFormat={settings.dateFormat}
                  onSelectRow={handleSelectRow}
                  onCheckoutBranch={doCheckoutBranch}
                  onCheckoutCommit={doCheckoutCommit}
                  onCreateBranchAt={(sha) => openBranchPrompt(sha)}
                  onCreateTagAt={(sha) => openTagPrompt(sha)}
                  onMergeBranch={doMergeBranch}
                  onRebaseBranch={doRebaseBranch}
                  onDragMerge={(src, target) => {
                    const curBranch = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
                    if (isNativeActive) {
                      void (async () => {
                        if (curBranch !== target) {
                          const ok = await runNativeGit(['checkout', target], `Checked out '${target}'`, activeRepo, true);
                          if (!ok) return;
                        }
                        await runNativeGit(['merge', src], `Merged '${src}' into '${target}'`);
                      })();
                      return;
                    }
                    if (curBranch !== target) {
                      const co = checkoutBranch(activeRepo, target);
                      if (!co.ok) {
                        applyResult(co);
                        return;
                      }
                      applyResult(mergeBranch(co.repo, src));
                    } else {
                      applyResult(mergeBranch(activeRepo, src));
                    }
                  }}
                  onDragRebase={(src, target) => {
                    const curBranch = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
                    if (isNativeActive) {
                      void (async () => {
                        if (curBranch !== src) {
                          const ok = await runNativeGit(['checkout', src], `Checked out '${src}'`, activeRepo, true);
                          if (!ok) return;
                        }
                        await runNativeGit(['rebase', target], `Rebased '${src}' onto '${target}'`);
                      })();
                      return;
                    }
                    if (curBranch !== src) {
                      const co = checkoutBranch(activeRepo, src);
                      if (!co.ok) {
                        applyResult(co);
                        return;
                      }
                      applyResult(rebaseOnto(co.repo, target));
                    } else {
                      applyResult(rebaseOnto(activeRepo, target));
                    }
                  }}
                  onCherryPick={doCherryPick}
                  onRevertCommit={doRevertCommit}
                  onResetToCommit={doResetToCommit}
                  onEditCommitMessage={(sha) => openEditCommitPrompt(sha)}
                  onDropCommit={(sha) => {
                    if (isNativeActive) {
                      void runNativeGit(['rebase', '--onto', `${sha}^`, sha], `Dropped commit ${sha.slice(0, 7)}`);
                    } else {
                      applyResult(dropCommit(activeRepo, sha));
                    }
                  }}
                  onMoveCommit={(sha, dir) => applyResult(moveCommit(activeRepo, sha, dir))}
                  onInteractiveRebase={(baseId) => setRebaseBaseCommitId(baseId)}
                  onCreatePatch={(sha) => {
                    const patch = generateCommitPatch(activeRepo, sha);
                    if (!patch) {
                      showToast('Could not generate patch for commit.', false);
                      return;
                    }
                    const shortSha = sha.slice(0, 7);
                    const blob = new Blob([patch], { type: 'text/x-patch;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${shortSha}.patch`;
                    a.click();
                    URL.revokeObjectURL(url);
                    showToast(`Downloaded patch ${shortSha}.patch`);
                  }}
                  onCopyCommitLink={(sha) => {
                    const cleanRemote = activeRepo.remoteUrl
                      .replace(/\.git$/i, '')
                      .replace(/^git@([^:]+):/, 'https://$1/');
                    const url = `${cleanRemote}/commit/${sha}`;
                    handleCopyText(url, `Copied remote link to ${sha.slice(0, 7)}`);
                  }}
                  onBrowseCommit={(sha) => openSnapshot({ kind: 'commit', commitId: sha })}
                  onCopySha={handleCopySha}
                  onOpenConflictResolver={() => {
                    const first = activeRepo.mergeState
                      ? Object.keys(activeRepo.mergeState.conflicts)[0]
                      : null;
                    if (first) setConflictViewPath(first);
                  }}
                  onAbortMerge={doAbortMerge}
                />
              )}
            </div>

            {terminalOpen && (
              <GitTerminal
                repo={activeRepo}
                entries={terminalLogs[activeRepo.id] ?? []}
                fontSize={settings.terminalFontSize}
                shellName={settings.terminalShell}
                onExecute={handleTerminalCommand}
                onClear={() =>
                  setTerminalLogs((prev) => ({
                    ...prev,
                    [activeRepo.id]: [],
                  }))
                }
                onClose={() => setTerminalOpen(false)}
              />
            )}
          </main>

          {/* Right Context Inspector */}
          <RightInspector
            repo={activeRepo}
            selectedId={effectiveSelectedId}
            selectedStashId={selectedStashId}
            selectedPrId={selectedPrId}
            activeDiffPath={syncedDiff?.path ?? null}
            aiBackend={settings.aiBackend}
            commitStyle={settings.commitStyle}
            proactiveConflictDetection={settings.proactiveConflictDetection}
            onOpenAiSettings={() => openSettings('integrations', 'ai')}
            onNotify={showToast}
            onOpenWorkingTree={() => {
              setSelectedRowId('__WIP__');
              setSelectedPrId(null);
              setSelectedStashId(null);
            }}
            onBrowseCommit={(sha) => openSnapshot({ kind: 'commit', commitId: sha })}
            onOpenDiff={(req) => {
              setConflictViewPath(null);
              setSnapshotTarget(null);
              setFileHistoryState(null);
              setActiveDiff(req);
            }}
            onOpenFileHistory={(fp) => openFileHistory(fp)}
            onOpenConflictFile={(p) => {
              setActiveDiff(null);
              setSnapshotTarget(null);
              setFileHistoryState(null);
              setConflictViewPath(p);
            }}
            onStageFile={doStageFile}
            onUnstageFile={doUnstageFile}
            onStageAll={doStageAll}
            onUnstageAll={doUnstageAll}
            onDiscardFile={doDiscardFile}
            onCreateFile={(p, content) => void doWriteWorkingFile(p, content, true)}
            onDeleteFile={(p) => void doDeleteWorkingFile(p)}
            onCommit={doCommit}
            onSelectCommit={(sha) => handleSelectRow(sha)}
            onCreateBranchAt={(sha) => openBranchPrompt(sha)}
            onCreateTagAt={(sha) => openTagPrompt(sha)}
            onCherryPick={doCherryPick}
            onRevertCommit={doRevertCommit}
            onCopySha={handleCopySha}
            onPopStash={(id) => {
              doApplyStash(id, true);
              setSelectedStashId(null);
            }}
            onApplyStash={(id) => doApplyStash(id, false)}
            onDropStash={(id) => {
              doDropStash(id);
              setSelectedStashId(null);
            }}
            onMergePr={(prId) => {
              const ok = applyResult(mergePullRequest(activeRepo, prId));
              if (ok) setSelectedPrId(null);
            }}
          />
        </div>
      )}

      {/* Modals */}
      <PromptModal
        config={promptConfig}
        onClose={() => setPromptConfig(null)}
        onConfirm={handlePromptConfirm}
      />

      <RepoManagerModal
        open={repoModalOpen}
        initialTab={repoModalTab}
        isDesktop={isDesktop}
        defaultCloneDir={
          desktopHomeDir && settings.defaultCloneDir === '~/Projects'
            ? `${desktopHomeDir}/Projects`
            : settings.defaultCloneDir
        }
        defaultBranchName={settings.defaultBranchName}
        recentRepos={recentRepos}
        onClose={() => setRepoModalOpen(false)}
        onOpenIntegrations={(prov) => openSettings('integrations', prov ?? 'github')}
        onOpenNativePath={handleOpenNativePath}
        onRemoveRecentRepo={(p) => setRecentRepos(removeRecentLocalRepo(p))}
        onPickNativeFolder={pickNativeFolder}
        onCloneNativeRepo={handleCloneNativeRepo}
        onInitNativeRepo={handleInitNativeRepo}
        onClonedWebRepo={(newRepo) => {
          setRepos((prev) => [...prev, newRepo]);
          handleSelectRepo(newRepo.id);
          showToast(`Cloned '${newRepo.name}'`);
        }}
        onCreateBlank={(name, defaultBranch) => {
          const userName = settings.gitUserName.trim() || 'Git User';
          const userEmail = settings.gitUserEmail.trim() || 'user@example.com';
          const fresh = createBlankRepo(name, {
            defaultBranch: defaultBranch || settings.defaultBranchName || 'main',
            user: {
              name: userName,
              email: userEmail,
              initials: computeInitials(userName),
              color: '#14B8A6',
            },
          });
          setRepos((prev) => [...prev, fresh]);
          handleSelectRepo(fresh.id);
          showToast(`Initialized repository '${fresh.name}'`);
        }}
        onImportFolder={(name, files) => {
          const userName = settings.gitUserName.trim() || 'Git User';
          const userEmail = settings.gitUserEmail.trim() || 'user@example.com';
          const imported = createBlankRepo(name, {
            files,
            defaultBranch: settings.defaultBranchName || 'main',
            user: {
              name: userName,
              email: userEmail,
              initials: computeInitials(userName),
              color: '#14B8A6',
            },
          });
          setRepos((prev) => [...prev, imported]);
          handleSelectRepo(imported.id);
          showToast(`Imported '${imported.name}' (${Object.keys(files).length} files)`);
        }}
      />

      <CommandPaletteModal
        open={paletteOpen}
        repo={activeRepo}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      {activeRepo && rebaseBaseCommitId && activeRepo.commits[rebaseBaseCommitId] && (
        <Suspense fallback={null}>
          <InteractiveRebaseModal
            baseCommit={activeRepo.commits[rebaseBaseCommitId]}
            commits={getLinearChildrenOfCommit(activeRepo, rebaseBaseCommitId)}
            branchLabel={activeRepo.head.type === 'branch' ? activeRepo.head.ref : 'HEAD'}
            onExecute={(plan: InteractiveRebaseItem[]) => {
              const ok = applyResult(interactiveRebase(activeRepo, rebaseBaseCommitId, plan));
              if (ok) setRebaseBaseCommitId(null);
            }}
            onClose={() => setRebaseBaseCommitId(null)}
          />
        </Suspense>
      )}

      {/* Non-blocking Action Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-3.5 py-2 rounded-lg border shadow-xl text-xs font-medium transition-opacity ${
            toast.ok
              ? 'bg-white dark:bg-[#1E2535] border-[#CBD5E1] dark:border-[#343E54] text-slate-900 dark:text-slate-100'
              : 'bg-rose-50 dark:bg-[#2A1720] border-rose-300 dark:border-rose-700/70 text-rose-900 dark:text-rose-100'
          }`}
        >
          {toast.ok ? (
            <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
