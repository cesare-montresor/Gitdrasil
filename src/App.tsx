import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { SettingsTabId, SettingsView } from './components/SettingsView';
import { buildCommitGraph, getHeadCommitId } from './git/graphLayout';
import {
  createAtlasUiRepo,
  createBlankRepo,
  createGitdrasilCoreRepo,
  loadPersistedRepos,
  savePersistedRepos,
} from './git/sampleRepos';
import { RepoState, TerminalEntry } from './git/types';
import { TopToolbar } from './components/TopToolbar';
import { RepoSidebar } from './components/RepoSidebar';
import { CommitGraph } from './components/CommitGraph';
import { ActiveDiffRequest, RightInspector } from './components/RightInspector';
import { DiffViewer } from './components/DiffViewer';
import { FileHistoryView } from './components/FileHistoryView';
import {
  RepoSnapshotView,
  SnapshotRefTarget,
  formatSnapshotLabel,
} from './components/RepoSnapshotView';
import { ConflictResolver } from './components/ConflictResolver';
import { GitTerminal } from './components/GitTerminal';
import {
  CommandPaletteModal,
  PaletteCommand,
  PromptModal,
  PromptModalConfig,
  RepoManagerModal,
} from './components/Modals';
import { InteractiveRebaseModal } from './components/InteractiveRebaseModal';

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
  const [repos, setRepos] = useState<RepoState[]>(() => loadPersistedRepos());
  const [activeRepoId, setActiveRepoId] = useState<string>(() => loadPersistedRepos()[0]?.id ?? '');
  const [settings, setSettings] = useState<UserSettings>(() => loadUserSettings());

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
  const [settingsView, setSettingsView] = useState<{
    open: boolean;
    tab: SettingsTabId;
    integrationSubTab?: GitProviderId | 'ai';
  }>({ open: false, tab: 'general' });
  const [promptConfig, setPromptConfig] = useState<PromptModalConfig | null>(null);
  const [rebaseBaseCommitId, setRebaseBaseCommitId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const isDark = settings.theme === 'dark';

  const activeRepo = useMemo(
    () => repos.find((r) => r.id === activeRepoId) ?? repos[0],
    [repos, activeRepoId]
  );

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

  // Persist repos automatically
  useEffect(() => {
    savePersistedRepos(repos);
  }, [repos]);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.gitUserName !== undefined || patch.gitUserEmail !== undefined) {
        const name = next.gitUserName.trim() || 'Gitdrasil User';
        const email = next.gitUserEmail.trim() || 'user@gitdrasil.dev';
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
      return next;
    });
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
      } else if (!isInput && !settingsView.open && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          applyResult(redoAction(activeRepo));
        } else {
          applyResult(undoAction(activeRepo));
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

  const workingChanges = useMemo(() => getWorkingChanges(activeRepo), [activeRepo]);

  const { rows, maxLanes } = useMemo(
    () =>
      buildCommitGraph(activeRepo, {
        searchQuery,
        soloBranches,
        hiddenBranches,
        hasWipChanges: workingChanges.hasAnyChanges,
        laneColors: effectivePalette.graphLanes,
      }),
    [
      activeRepo,
      searchQuery,
      soloBranches,
      hiddenBranches,
      workingChanges.hasAnyChanges,
      effectivePalette.graphLanes,
    ]
  );

  // Ensure selection stays valid when switching repos or after committing
  const effectiveSelectedId = useMemo(() => {
    if (selectedRowId === '__WIP__') {
      return '__WIP__';
    }
    if (selectedRowId && activeRepo.commits[selectedRowId]) {
      return selectedRowId;
    }
    return workingChanges.hasAnyChanges ? '__WIP__' : getHeadCommitId(activeRepo);
  }, [selectedRowId, workingChanges.hasAnyChanges, activeRepo]);

  const wipSummaryText = useMemo(() => {
    if (activeRepo.mergeState?.inProgress) {
      const rem = Object.values(activeRepo.mergeState.conflicts).filter((c) => !c.resolved).length;
      return `Merge in progress (${rem} conflict${rem === 1 ? '' : 's'} remaining)`;
    }
    const parts: string[] = [];
    if (workingChanges.staged.length > 0) parts.push(`${workingChanges.staged.length} staged`);
    if (workingChanges.unstaged.length > 0) parts.push(`${workingChanges.unstaged.length} unstaged`);
    return parts.length > 0 ? `Working directory · ${parts.join(', ')}` : 'Working directory clean';
  }, [activeRepo.mergeState, workingChanges]);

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
    if (repos.length <= 1) return;
    const next = repos.filter((r) => r.id !== id);
    setRepos(next);
    if (activeRepoId === id) {
      handleSelectRepo(next[0].id);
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
    const res = runGitCommand(activeRepo, cmd);
    applyResult(res, true);
    const entry: TerminalEntry = {
      id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      command: cmd,
      output: res.message,
      isError: !res.ok,
      timestamp: Date.now(),
    };
    setTerminalLogs((prev) => ({
      ...prev,
      [activeRepo.id]: [...(prev[activeRepo.id] ?? []), entry],
    }));
  };

  const handlePromptConfirm = (value: string) => {
    if (!promptConfig) return;
    if (promptConfig.kind === 'branch') {
      applyResult(createBranch(activeRepo, value, promptConfig.commitId, true));
    } else if (promptConfig.kind === 'tag') {
      const targetId = promptConfig.commitId ?? getHeadCommitId(activeRepo);
      if (targetId) applyResult(createTag(activeRepo, value, targetId));
    } else if (promptConfig.kind === 'stash') {
      applyResult(stashChanges(activeRepo, value));
    } else if (promptConfig.kind === 'rename-branch' && promptConfig.branchName) {
      applyResult(renameBranch(activeRepo, promptConfig.branchName, value));
    } else if (promptConfig.kind === 'edit-commit' && promptConfig.commitId) {
      applyResult(editCommitMessage(activeRepo, promptConfig.commitId, value));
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
    const activeBranch = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
    const base: PaletteCommand[] = [
      {
        id: 'cmd-fetch',
        label: 'Fetch from origin',
        group: 'Remote',
        action: () => applyResult(fetchRemote(activeRepo)),
      },
      {
        id: 'cmd-pull',
        label: 'Pull upstream branch',
        group: 'Remote',
        action: () => applyResult(pullBranch(activeRepo)),
      },
      {
        id: 'cmd-push',
        label: 'Push current branch to origin',
        group: 'Remote',
        action: () => applyResult(pushBranch(activeRepo)),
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
        action: () => applyResult(stageAll(activeRepo)),
      },
      {
        id: 'cmd-unstage-all',
        label: 'Unstage all files',
        group: 'Staging',
        action: () => applyResult(unstageAll(activeRepo)),
      },
      {
        id: 'cmd-stash',
        label: 'Stash uncommitted changes...',
        group: 'Stash',
        action: () => openStashPrompt(),
      },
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
      {
        id: 'cmd-terminal',
        label: terminalOpen ? 'Hide Git Terminal' : 'Open Git Terminal',
        group: 'View',
        action: () => setTerminalOpen((v) => !v),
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
      {
        id: 'cmd-repo-modal',
        label: 'New or Import Local Repository...',
        group: 'Workspace',
        action: () => setRepoModalOpen(true),
      },
    ];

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

    for (const br of Object.keys(activeRepo.branches)) {
      if (br !== activeBranch) {
        base.push({
          id: `co-${br}`,
          label: `Checkout ${br}`,
          group: 'Checkout Branch',
          action: () => applyResult(checkoutBranch(activeRepo, br)),
        });
        if (activeBranch) {
          base.push({
            id: `mg-${br}`,
            label: `Merge ${br} into ${activeBranch}`,
            group: 'Merge Branch',
            action: () => applyResult(mergeBranch(activeRepo, br)),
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

    return base;
  }, [
    activeRepo,
    activeTemplate.id,
    applyResult,
    isDark,
    terminalOpen,
    settings.customTemplates,
    showToast,
    updateSettings,
    openSettings,
    openSnapshot,
    openFileHistory,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Top Tabs + GitKraken Action Bar */}
      <TopToolbar
        repos={repos}
        activeRepo={activeRepo}
        onSelectRepo={handleSelectRepo}
        onCloseRepo={handleCloseRepo}
        onOpenRepoModal={() => setRepoModalOpen(true)}
        onOpenIntegrations={() => openSettings('integrations', 'github')}
        settingsOpen={settingsView.open}
        onOpenSettings={() =>
          setSettingsView((prev) =>
            prev.open ? { ...prev, open: false } : { open: true, tab: 'general' }
          )
        }
        onUndo={() => applyResult(undoAction(activeRepo))}
        onRedo={() => applyResult(redoAction(activeRepo))}
        onFetch={() => applyResult(fetchRemote(activeRepo))}
        onPull={() => applyResult(pullBranch(activeRepo))}
        onPush={() => applyResult(pushBranch(activeRepo))}
        onNewBranch={() => openBranchPrompt()}
        onStash={openStashPrompt}
        onPopStash={() => {
          if (activeRepo.stashes[0]) {
            applyResult(applyStash(activeRepo, activeRepo.stashes[0].id, true));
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
        onToggleSnapshot={() => {
          if (snapshotTarget) {
            setSnapshotTarget(null);
          } else if (activeRepo.head.type === 'branch') {
            openSnapshot({ kind: 'branch', name: activeRepo.head.ref });
          } else {
            openSnapshot({ kind: 'commit', commitId: activeRepo.head.commitId });
          }
        }}
      />

      {/* Full-Viewport Preferences View OR Main 3-Pane Git Workbench */}
      {settingsView.open ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <SettingsView
            key={`${settingsView.tab}-${settingsView.integrationSubTab ?? ''}`}
            initialTab={settingsView.tab}
            initialIntegrationSubTab={settingsView.integrationSubTab}
            activeRepoName={activeRepo.name}
            settings={settings}
            onUpdateSettings={updateSettings}
            onResetSettings={() => {
              updateSettings(DEFAULT_SETTINGS);
              showToast('Restored default preferences');
            }}
            onClonedRepo={(newRepo) => {
              setRepos((prev) => [...prev, newRepo]);
              handleSelectRepo(newRepo.id);
            }}
            onNotify={showToast}
            onExit={() => setSettingsView((prev) => ({ ...prev, open: false }))}
          />
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Sidebar */}
          <RepoSidebar
            repo={activeRepo}
            soloBranches={soloBranches}
            hiddenBranches={hiddenBranches}
            selectedPrId={selectedPrId}
            selectedStashId={selectedStashId}
            onCheckoutBranch={(name) => applyResult(checkoutBranch(activeRepo, name))}
            onCheckoutCommit={(sha) => applyResult(checkoutCommit(activeRepo, sha))}
            onCreateBranch={(fromCommitId) => openBranchPrompt(fromCommitId)}
            onCreateTagAt={(sha) => openTagPrompt(sha)}
            onRenameBranch={(oldName) => openRenameBranchPrompt(oldName)}
            onMergeBranch={(src) => applyResult(mergeBranch(activeRepo, src))}
            onRebaseBranch={(onto) => applyResult(rebaseOnto(activeRepo, onto))}
            onDeleteBranch={(name) => applyResult(deleteBranch(activeRepo, name))}
            onResetToCommit={(sha, mode) => applyResult(resetBranch(activeRepo, sha, mode))}
            onEditCommitMessage={(sha) => openEditCommitPrompt(sha)}
            onRevertCommit={(sha) => applyResult(revertCommit(activeRepo, sha))}
            onPull={() => applyResult(pullBranch(activeRepo))}
            onPush={() => applyResult(pushBranch(activeRepo))}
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
            onDeleteTag={(name) => applyResult(deleteTag(activeRepo, name))}
            onSelectStash={(id) => {
              setSelectedStashId(id);
              setSelectedPrId(null);
              setActiveDiff(null);
              setSnapshotTarget(null);
              setFileHistoryState(null);
              setConflictViewPath(null);
            }}
            onPopStash={(id) => {
              applyResult(applyStash(activeRepo, id, true));
              setSelectedStashId(null);
            }}
            onApplyStash={(id) => applyResult(applyStash(activeRepo, id, false))}
            onDropStash={(id) => {
              applyResult(dropStash(activeRepo, id));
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
            onFetch={() => applyResult(fetchRemote(activeRepo))}
          />

          {/* Center Pane (Commit Graph OR Diff Viewer OR 3-Way Merge Tool + Optional Bottom Terminal) */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {conflictViewPath && activeRepo.mergeState?.inProgress ? (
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
                  onAbortMerge={() => {
                    applyResult(abortMerge(activeRepo));
                    setConflictViewPath(null);
                  }}
                  onClose={() => setConflictViewPath(null)}
                />
              ) : fileHistoryState ? (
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
                    applyResult(editWorkingFile(activeRepo, p, content), true);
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
                      applyResult(checkoutBranch(activeRepo, t.name));
                    } else if (t.kind === 'remote') {
                      applyResult(checkoutBranch(activeRepo, t.fullName));
                    } else if (t.kind === 'tag') {
                      const tagObj = activeRepo.tags[t.name];
                      if (tagObj) applyResult(checkoutCommit(activeRepo, tagObj.commitId));
                    } else if (t.kind === 'commit') {
                      applyResult(checkoutCommit(activeRepo, t.commitId));
                    }
                  }}
                  onCreateBranchAt={(sha) => openBranchPrompt(sha)}
                  onRestoreFileToWorking={(fp, content, stageLabel) => {
                    applyResult(editWorkingFile(activeRepo, fp, content), true);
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
                  onStageFile={(p) => applyResult(stageFile(activeRepo, p))}
                  onUnstageFile={(p) => applyResult(unstageFile(activeRepo, p))}
                  onStageHunk={(p, idx) => applyResult(stageHunk(activeRepo, p, idx))}
                  onUnstageHunk={(p, idx) => applyResult(unstageHunk(activeRepo, p, idx))}
                  onDiscardHunk={(p, idx) => applyResult(discardHunk(activeRepo, p, idx))}
                  onSaveWorkingFile={(p, content) => {
                    applyResult(editWorkingFile(activeRepo, p, content));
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
                  onCheckoutBranch={(name) => applyResult(checkoutBranch(activeRepo, name))}
                  onCheckoutCommit={(sha) => applyResult(checkoutCommit(activeRepo, sha))}
                  onCreateBranchAt={(sha) => openBranchPrompt(sha)}
                  onCreateTagAt={(sha) => openTagPrompt(sha)}
                  onMergeBranch={(src) => applyResult(mergeBranch(activeRepo, src))}
                  onRebaseBranch={(onto) => applyResult(rebaseOnto(activeRepo, onto))}
                  onDragMerge={(src, target) => {
                    const curBranch = activeRepo.head.type === 'branch' ? activeRepo.head.ref : null;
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
                  onCherryPick={(sha) => applyResult(cherryPickCommit(activeRepo, sha))}
                  onRevertCommit={(sha) => applyResult(revertCommit(activeRepo, sha))}
                  onResetToCommit={(sha, mode) => applyResult(resetBranch(activeRepo, sha, mode))}
                  onEditCommitMessage={(sha) => openEditCommitPrompt(sha)}
                  onDropCommit={(sha) => applyResult(dropCommit(activeRepo, sha))}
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
                  onAbortMerge={() => applyResult(abortMerge(activeRepo))}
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
            onStageFile={(p) => applyResult(stageFile(activeRepo, p))}
            onUnstageFile={(p) => applyResult(unstageFile(activeRepo, p))}
            onStageAll={() => applyResult(stageAll(activeRepo))}
            onUnstageAll={() => applyResult(unstageAll(activeRepo))}
            onDiscardFile={(p) => applyResult(discardFile(activeRepo, p))}
            onCreateFile={(p, content) => applyResult(createWorkingFile(activeRepo, p, content))}
            onDeleteFile={(p) => applyResult(deleteWorkingFile(activeRepo, p))}
            onCommit={(summary, body, amend, autoStage) =>
              applyResult(createCommit(activeRepo, summary, body, { amend, autoStage }))
            }
            onSelectCommit={(sha) => handleSelectRow(sha)}
            onCreateBranchAt={(sha) => openBranchPrompt(sha)}
            onCreateTagAt={(sha) => openTagPrompt(sha)}
            onCherryPick={(sha) => applyResult(cherryPickCommit(activeRepo, sha))}
            onRevertCommit={(sha) => applyResult(revertCommit(activeRepo, sha))}
            onCopySha={handleCopySha}
            onPopStash={(id) => {
              applyResult(applyStash(activeRepo, id, true));
              setSelectedStashId(null);
            }}
            onApplyStash={(id) => applyResult(applyStash(activeRepo, id, false))}
            onDropStash={(id) => {
              applyResult(dropStash(activeRepo, id));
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
        onClose={() => setRepoModalOpen(false)}
        onCreateBlank={(name) => {
          const fresh = createBlankRepo(name);
          setRepos((prev) => [...prev, fresh]);
          handleSelectRepo(fresh.id);
          showToast(`Initialized repository '${fresh.name}'`);
        }}
        onImportFolder={(name, files) => {
          const imported = createBlankRepo(name, files);
          setRepos((prev) => [...prev, imported]);
          handleSelectRepo(imported.id);
          showToast(`Imported '${imported.name}' (${Object.keys(files).length} files)`);
        }}
        onResetDemos={() => {
          const fresh = [createGitdrasilCoreRepo(), createAtlasUiRepo()];
          setRepos(fresh);
          handleSelectRepo(fresh[0].id);
          showToast('Restored demo repositories');
        }}
      />

      <CommandPaletteModal
        open={paletteOpen}
        repo={activeRepo}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      {rebaseBaseCommitId && activeRepo.commits[rebaseBaseCommitId] && (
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
