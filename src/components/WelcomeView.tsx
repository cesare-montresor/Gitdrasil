import React, { useMemo, useState } from 'react';
import {
  Cloud,
  Download,
  FolderGit2,
  FolderOpen,
  HardDrive,
  Keyboard,
  Plus,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import { GitProviderId } from '../lib/apiClient';
import { RecentLocalRepo } from '../lib/nativeGitBridge';

interface WelcomeViewProps {
  isDesktop: boolean;
  recentRepos: RecentLocalRepo[];
  onOpenModal: (tab: 'open' | 'clone' | 'create') => void;
  onOpenRecentPath: (path: string) => Promise<void>;
  onRemoveRecentPath: (path: string) => void;
  onOpenIntegrations: (provider: GitProviderId) => void;
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  isDesktop,
  recentRepos,
  onOpenModal,
  onOpenRecentPath,
  onRemoveRecentPath,
  onOpenIntegrations,
}) => {
  const [search, setSearch] = useState('');
  const [openingPath, setOpeningPath] = useState<string | null>(null);
  const [error, setError] = useState('');

  const filteredRecents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recentRepos;
    return recentRepos.filter(
      (r) => r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q)
    );
  }, [recentRepos, search]);

  const handleOpenRecent = async (path: string) => {
    setOpeningPath(path);
    setError('');
    try {
      await onOpenRecentPath(path);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open repository.');
    } finally {
      setOpeningPath(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      <div className="max-w-5xl mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-10">
        {/* Left: Repositories Actions & Recent History */}
        <section className="space-y-6 min-w-0">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              Repositories
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {isDesktop
                ? 'Open an existing Git repository on disk, clone from a remote provider, or initialize a new project.'
                : 'Initialize a workspace repository, import a local project folder, or clone from a connected provider.'}
            </p>
          </div>

          {/* Primary Open / Clone / Create Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenModal('open')}
              className="flex items-center gap-2 h-9 px-4 rounded-md text-xs font-semibold bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-teal-500/70 hover:bg-[var(--surface-hover)] transition-colors"
            >
              <FolderOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>Open</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('clone')}
              className="flex items-center gap-2 h-9 px-4 rounded-md text-xs font-semibold bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-teal-500/70 hover:bg-[var(--surface-hover)] transition-colors"
            >
              <Download className="w-4 h-4 text-sky-500" />
              <span>Clone</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('create')}
              className="flex items-center gap-2 h-9 px-4 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Create</span>
            </button>
          </div>

          {/* Recent Repositories Search + List */}
          <div className="space-y-3 pt-2">
            <div className="relative max-w-md">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search recent repositories..."
                aria-label="Search recent repositories"
                className="w-full h-8 pl-8 pr-3 text-xs rounded-md bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-teal-500"
              />
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Recent
              </div>

              {filteredRecents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--surface-panel)]/50 px-5 py-8 text-center space-y-2">
                  <FolderGit2 className="w-7 h-7 text-[var(--text-muted)] mx-auto opacity-70" />
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    {recentRepos.length === 0
                      ? 'No repositories opened yet'
                      : 'No matching recent repositories'}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-muted)] max-w-sm mx-auto">
                    {isDesktop
                      ? 'Use Open, Clone, or Create above to start working with a local Git repository.'
                      : 'Click Create to initialize a repository or Open to import a local project folder.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] divide-y divide-[var(--border-subtle)]">
                  {filteredRecents.map((repo) => (
                    <div
                      key={repo.path}
                      className="group flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      <button
                        type="button"
                        disabled={openingPath === repo.path}
                        onClick={() => void handleOpenRecent(repo.path)}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                      >
                        <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <span className="text-xs font-semibold text-teal-600 dark:text-teal-400 shrink-0">
                          {repo.name}
                        </span>
                        <span className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {repo.path}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveRecentPath(repo.path)}
                        title="Remove from recent repositories"
                        aria-label={`Remove ${repo.name} from recent repositories`}
                        className="p-1 rounded text-[var(--text-muted)] hover:text-rose-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {error && <p className="text-xs text-rose-500 pt-1">{error}</p>}
            </div>
          </div>
        </section>

        {/* Right: Integrations & Shortcuts */}
        <aside className="space-y-6">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Connect Integrations
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Link Git hosting accounts to browse repositories, manage SSH keys, and review pull requests.
            </p>
            <div className="space-y-2">
              {(
                [
                  { id: 'github', label: 'GitHub', detail: 'OAuth2 & SSH keys', icon: Cloud },
                  { id: 'gitlab', label: 'GitLab', detail: 'Cloud & Self-Managed', icon: Cloud },
                  { id: 'bitbucket', label: 'Bitbucket', detail: 'Cloud & Data Center', icon: Cloud },
                  { id: 'custom', label: 'Self-Hosted Git', detail: 'Gitea, Forgejo, Azure DevOps', icon: Server },
                ] as const
              ).map(({ id, label, detail, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onOpenIntegrations(id)}
                  className="w-full px-3 py-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-teal-500/60 hover:bg-[var(--surface-hover)] flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">{detail}</div>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-teal-600 dark:text-teal-400 shrink-0">
                    Connect
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <Keyboard className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Quick Shortcuts</span>
            </div>
            <div className="space-y-1.5 text-[11.5px] text-[var(--text-muted)]">
              <div className="flex items-center justify-between">
                <span>Command Palette</span>
                <kbd className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  Ctrl/⌘ K
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>Git Terminal</span>
                <kbd className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  Ctrl `
                </kbd>
              </div>
              <div className="flex items-center justify-between">
                <span>Preferences</span>
                <kbd className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                  Ctrl/⌘ ,
                </kbd>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
