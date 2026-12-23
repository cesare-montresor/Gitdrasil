import { AiProviderBackend, CommitStyle } from './apiClient';
import { AppearanceTemplate, ThemePaletteTokens } from './themeTemplates';

export interface SshHostProfile {
  id: string;
  alias: string;
  hostName: string;
  user: string;
  port: number;
  identityFile: string;
}

export interface UserSettings {
  // General
  defaultBranchName: string;
  autoFetchMinutes: 0 | 1 | 5 | 15;
  defaultCloneDir: string;
  externalEditor: 'vscode' | 'cursor' | 'zed' | 'neovim' | 'jetbrains';
  keepSubmodulesUpToDate: boolean;
  rememberTabs: boolean;
  deleteOrigFilesAfterMerge: boolean;
  proactiveConflictDetection: boolean;

  // UI Customization & Theme Templates
  theme: 'dark' | 'light';
  activeTemplateId: string;
  darkPaletteOverrides: Partial<ThemePaletteTokens>;
  lightPaletteOverrides: Partial<ThemePaletteTokens>;
  customTemplates: AppearanceTemplate[];
  graphRowHeight: 34 | 38 | 44;
  showAuthorColumn: boolean;
  dateFormat: 'relative' | 'iso';
  defaultDiffMode: 'unified' | 'split';
  diffFontSize: 12 | 13 | 14;
  diffLineWrap: boolean;
  showBaseInThreeWay: boolean;

  // Git Config & Profile
  gitUserName: string;
  gitUserEmail: string;
  pullStrategy: 'merge' | 'rebase' | 'ff-only';
  pruneOnFetch: boolean;
  gpgSignCommits: boolean;
  gpgKeyId: string;

  // Repo-Specific Preferences
  repoEncoding: 'utf-8' | 'utf-16le' | 'iso-8859-1';
  gitflowEnabled: boolean;
  gitflowFeaturePrefix: string;
  gitflowReleasePrefix: string;
  lfsAutoTrack: boolean;

  // SSH
  sshKeyType: 'ed25519' | 'rsa';
  sshKeyPath: string;
  useLocalSshAgent: boolean;
  sshHosts: SshHostProfile[];

  // Editor & Terminal
  terminalShell: 'zsh' | 'bash' | 'fish' | 'pwsh';
  terminalFontSize: 12 | 13 | 14;
  tabSize: 2 | 4;

  // AI Preferences (keys live strictly server-side / OS keychain)
  aiBackend: AiProviderBackend;
  commitStyle: CommitStyle;

  // Desktop Releases (GitHub owner/repo)
  releaseRepo: string;
}

export const DEFAULT_SSH_HOSTS: SshHostProfile[] = [
  {
    id: 'host-github',
    alias: 'github.com',
    hostName: 'github.com',
    user: 'git',
    port: 22,
    identityFile: '~/.ssh/id_ed25519',
  },
  {
    id: 'host-gitlab',
    alias: 'gitlab.com',
    hostName: 'gitlab.com',
    user: 'git',
    port: 22,
    identityFile: '~/.ssh/id_ed25519',
  },
  {
    id: 'host-bitbucket',
    alias: 'bitbucket.org',
    hostName: 'bitbucket.org',
    user: 'git',
    port: 22,
    identityFile: '~/.ssh/id_ed25519',
  },
];

export const DEFAULT_SETTINGS: UserSettings = {
  defaultBranchName: 'main',
  autoFetchMinutes: 5,
  defaultCloneDir: '~/Projects',
  externalEditor: 'vscode',
  keepSubmodulesUpToDate: true,
  rememberTabs: true,
  deleteOrigFilesAfterMerge: false,
  proactiveConflictDetection: true,

  theme: 'dark',
  activeTemplateId: 'gitdrasil-nordic',
  darkPaletteOverrides: {},
  lightPaletteOverrides: {},
  customTemplates: [],
  graphRowHeight: 38,
  showAuthorColumn: true,
  dateFormat: 'relative',
  defaultDiffMode: 'unified',
  diffFontSize: 12,
  diffLineWrap: false,
  showBaseInThreeWay: true,

  gitUserName: 'Elena Rostova',
  gitUserEmail: 'elena@gitdrasil.dev',
  pullStrategy: 'merge',
  pruneOnFetch: true,
  gpgSignCommits: false,
  gpgKeyId: '',

  repoEncoding: 'utf-8',
  gitflowEnabled: false,
  gitflowFeaturePrefix: 'feature/',
  gitflowReleasePrefix: 'release/',
  lfsAutoTrack: false,

  sshKeyType: 'ed25519',
  sshKeyPath: '~/.ssh/id_ed25519',
  useLocalSshAgent: true,
  sshHosts: DEFAULT_SSH_HOSTS,

  terminalShell: 'zsh',
  terminalFontSize: 12,
  tabSize: 2,

  aiBackend: 'gemini',
  commitStyle: 'conventional',

  releaseRepo: '',
};

const SETTINGS_STORAGE_KEY = 'gitdrasil_user_settings_v2';

export function loadUserSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        darkPaletteOverrides:
          parsed.darkPaletteOverrides && typeof parsed.darkPaletteOverrides === 'object'
            ? parsed.darkPaletteOverrides
            : {},
        lightPaletteOverrides:
          parsed.lightPaletteOverrides && typeof parsed.lightPaletteOverrides === 'object'
            ? parsed.lightPaletteOverrides
            : {},
        customTemplates: Array.isArray(parsed.customTemplates) ? parsed.customTemplates : [],
        sshHosts:
          Array.isArray(parsed.sshHosts) && parsed.sshHosts.length > 0
            ? parsed.sshHosts
            : DEFAULT_SSH_HOSTS,
      };
    }
  } catch {
    // fallback
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveUserSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}
