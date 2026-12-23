import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  LatestReleaseResponse,
  ReleaseAssetCategory,
  fetchLatestRelease,
} from '../lib/apiClient';
import { UserSettings } from '../lib/settings';

interface ReleaseCenterProps {
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onNotify: (message: string, ok?: boolean) => void;
}

type DetectedOs = 'macos' | 'windows' | 'linux' | 'unknown';

function detectHostOs(): DetectedOs {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('win')) return 'windows';
  if (ua.includes('linux') || ua.includes('x11')) return 'linux';
  return 'unknown';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface PlatformTargetSpec {
  id: string;
  osGroup: DetectedOs;
  platform: string;
  formats: string;
  arch: string;
  assetName: string;
  installCmd: string;
  matchCategories: ReleaseAssetCategory[];
  assetFilter?: (name: string) => boolean;
}

const RELEASE_MATRIX: PlatformTargetSpec[] = [
  {
    id: 'macos',
    osGroup: 'macos',
    platform: 'macOS',
    formats: '.dmg · .zip (.app)',
    arch: 'Universal (Apple Silicon + Intel)',
    assetName: 'Gitdrasil-macos-universal.dmg',
    installCmd: 'Open .dmg and drag Gitdrasil.app to Applications',
    matchCategories: ['macos'],
  },
  {
    id: 'windows-x64',
    osGroup: 'windows',
    platform: 'Windows (x64)',
    formats: '.exe (NSIS) · .msi (WiX) · .zip',
    arch: 'x64 (Windows 10/11)',
    assetName: 'Gitdrasil-windows-x64-setup.exe',
    installCmd: 'Run Gitdrasil-windows-x64-setup.exe or msiexec /i Gitdrasil-windows-x64.msi',
    matchCategories: ['windows'],
    assetFilter: (name) => !name.toLowerCase().includes('arm64'),
  },
  {
    id: 'windows-arm64',
    osGroup: 'windows',
    platform: 'Windows (ARM64)',
    formats: '.exe (NSIS) · .zip',
    arch: 'ARM64 (Windows 11 on ARM)',
    assetName: 'Gitdrasil-windows-arm64-setup.exe',
    installCmd: 'Run Gitdrasil-windows-arm64-setup.exe',
    matchCategories: ['windows'],
    assetFilter: (name) => name.toLowerCase().includes('arm64'),
  },
  {
    id: 'linux-deb',
    osGroup: 'linux',
    platform: 'Debian / Ubuntu / Mint',
    formats: '.deb',
    arch: 'x64 & ARM64',
    assetName: 'Gitdrasil-linux-x64.deb',
    installCmd: 'sudo apt install ./Gitdrasil-linux-x64.deb',
    matchCategories: ['linux-deb'],
  },
  {
    id: 'linux-rpm',
    osGroup: 'linux',
    platform: 'Fedora / RHEL / openSUSE',
    formats: '.rpm',
    arch: 'x64 & ARM64',
    assetName: 'Gitdrasil-linux-x64.rpm',
    installCmd: 'sudo dnf install ./Gitdrasil-linux-x64.rpm',
    matchCategories: ['linux-rpm'],
  },
  {
    id: 'linux-appimage',
    osGroup: 'linux',
    platform: 'Universal Linux',
    formats: '.AppImage · .zip',
    arch: 'x64 & ARM64',
    assetName: 'Gitdrasil-linux-x64.AppImage',
    installCmd: 'chmod +x Gitdrasil-linux-x64.AppImage && ./Gitdrasil-linux-x64.AppImage',
    matchCategories: ['linux-appimage'],
  },
  {
    id: 'linux-flatpak',
    osGroup: 'linux',
    platform: 'Linux Flatpak (Sandboxed)',
    formats: '.flatpak',
    arch: 'x64 & ARM64',
    assetName: 'Gitdrasil-linux-x64.flatpak',
    installCmd: 'flatpak install --user ./Gitdrasil-linux-x64.flatpak && flatpak run dev.gitdrasil.app',
    matchCategories: ['linux-flatpak'],
  },
  {
    id: 'vscode',
    osGroup: 'unknown',
    platform: 'VS Code Sidebar Extension',
    formats: '.vsix',
    arch: 'Cross-Platform',
    assetName: 'gitdrasil-vscode.vsix',
    installCmd: 'code --install-extension gitdrasil-vscode.vsix',
    matchCategories: ['vscode'],
  },
];

export const ReleaseCenter: React.FC<ReleaseCenterProps> = ({
  settings,
  onUpdateSettings,
  onNotify,
}) => {
  const hostOs = useMemo(() => detectHostOs(), []);
  const [repoInput, setRepoInput] = useState(settings.releaseRepo);
  const [loading, setLoading] = useState(false);
  const [releaseData, setReleaseData] = useState<LatestReleaseResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyCmd = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
    onNotify('Copied command to clipboard.');
  };

  const loadRelease = useCallback(async (repoSlug?: string, notifyOnSuccess = false) => {
    setLoading(true);
    setFetchError(null);
    try {
      const data = await fetchLatestRelease(repoSlug);
      setReleaseData(data);
      if (data.configuredRepo && !repoSlug) {
        setRepoInput(data.configuredRepo);
      }
      if (notifyOnSuccess) {
        if (data.release) {
          onNotify(`Loaded Gitdrasil ${data.release.tagName} (${data.release.assets.length} files).`);
        } else if (data.message) {
          onNotify(data.message, false);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch GitHub Releases.';
      setFetchError(msg);
      if (notifyOnSuccess) onNotify(msg, false);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadRelease(settings.releaseRepo || undefined, false);
  }, [settings.releaseRepo, loadRelease]);

  const handleConnectReleaseRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = repoInput
      .trim()
      .replace(/^https?:\/\/github\.com\//i, '')
      .replace(/\.git$/i, '')
      .replace(/\/+$/, '');
    setRepoInput(cleaned);
    onUpdateSettings({ releaseRepo: cleaned });
    loadRelease(cleaned, true);
  };

  const liveAssets = releaseData?.release?.assets ?? [];
  const checksumAsset = liveAssets.find((a) => a.category === 'checksums');
  const allClientsZip = liveAssets.find((a) => a.name.toLowerCase().includes('all-clients'));

  return (
    <div className="space-y-6">
      {/* GitHub Releases Feed Connector */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              GitHub Releases Download Feed
            </h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Connect your Gitdrasil GitHub repository to display live direct download links for every OS installer.
            </p>
          </div>
          {hostOs !== 'unknown' && (
            <span className="text-[11px] font-mono text-teal-600 dark:text-teal-400">
              Detected OS: {hostOs === 'macos' ? 'macOS' : hostOs === 'windows' ? 'Windows' : 'Linux'}
            </span>
          )}
        </div>

        <form onSubmit={handleConnectReleaseRepo} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="owner/gitdrasil (e.g. your-username/gitdrasil)"
            aria-label="GitHub Releases repository slug"
            className="flex-1 min-w-[220px] h-8 px-2.5 text-xs font-mono rounded-md bg-[var(--surface-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-teal-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Fetch Latest Release</span>
          </button>
          {releaseData?.release?.htmlUrl && (
            <a
              href={releaseData.release.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500/60 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>GitHub Release</span>
            </a>
          )}
        </form>

        {fetchError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{fetchError}</p>
        )}
        {!fetchError && !releaseData?.release && releaseData?.message && (
          <p className="text-xs text-[var(--text-muted)]">{releaseData.message}</p>
        )}

        {/* Active Published Release Summary */}
        {releaseData?.release && (
          <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-mono">
              <Package className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span className="font-semibold text-[var(--text-primary)]">
                {releaseData.release.tagName}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-muted)] tabular-nums">
                {liveAssets.length} downloadable asset{liveAssets.length === 1 ? '' : 's'}
              </span>
              {releaseData.release.publishedAt && (
                <>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-muted)]">
                    Published {releaseData.release.publishedAt.slice(0, 10)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {checksumAsset && (
                <a
                  href={checksumAsset.downloadUrl}
                  download={checksumAsset.name}
                  className="flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)] hover:text-teal-500"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>SHA256SUMS.txt</span>
                </a>
              )}
              {allClientsZip && (
                <a
                  href={allClientsZip.downloadUrl}
                  download={allClientsZip.name}
                  className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium border border-[var(--border-subtle)] bg-[var(--surface-canvas)] text-[var(--text-primary)] hover:border-teal-500"
                >
                  <Download className="w-3 h-3 text-teal-500" />
                  <span>All Clients (.zip · {formatBytes(allClientsZip.size)})</span>
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Multi-Platform Installer Matrix (Direct Downloads + Install Commands) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Installers by Operating System
          </h3>
          <span className="text-[11px] text-[var(--text-muted)]">
            Native Tauri v2 + Rust binaries + VS Code sidebar extension
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {RELEASE_MATRIX.map((target) => {
            const isRecommended = hostOs !== 'unknown' && target.osGroup === hostOs;
            const matchingAssets = liveAssets.filter(
              (a) =>
                target.matchCategories.includes(a.category) &&
                (!target.assetFilter || target.assetFilter(a.name))
            );

            return (
              <div
                key={target.id}
                className={`rounded-lg border p-3.5 bg-[var(--surface-panel)] flex flex-col justify-between gap-3 ${
                  isRecommended
                    ? 'border-teal-500/70'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Laptop className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {target.platform}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-teal-600 dark:text-teal-400 shrink-0">
                      {target.formats}
                    </span>
                  </div>

                  <div className="text-[11px] text-[var(--text-muted)]">
                    {target.arch}
                    {isRecommended ? ' · Recommended for your system' : ''}
                  </div>

                  {/* Live Download Buttons when Release is fetched */}
                  {matchingAssets.length > 0 ? (
                    <div className="pt-1.5 space-y-1.5">
                      {matchingAssets.map((asset) => (
                        <a
                          key={asset.id}
                          href={asset.downloadUrl}
                          download={asset.name}
                          className="flex items-center justify-between gap-2 h-8 px-2.5 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                        >
                          <span className="flex items-center gap-1.5 truncate font-mono text-[11px]">
                            <Download className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{asset.name}</span>
                          </span>
                          <span className="font-mono text-[10px] tabular-nums opacity-90 shrink-0">
                            {formatBytes(asset.size)}
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="pt-1 flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                      <span className="truncate">{target.assetName}</span>
                      <span className="shrink-0 opacity-75">Built on tag push</span>
                    </div>
                  )}
                </div>

                {/* Copyable Install Command */}
                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <code className="text-[10.5px] font-mono text-[var(--text-muted)] truncate">
                    {target.installCmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyCmd(`inst-${target.id}`, target.installCmd)}
                    title="Copy install instruction"
                    className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
                  >
                    {copiedKey === `inst-${target.id}` ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Automated Release Pipeline & Local Build Commands */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Publish Cross-Platform Release (.dmg, .exe, .msi, .deb, .rpm, .AppImage, .flatpak)
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              copyCmd(
                'tag-release',
                'npm run version:sync && git checkout -B release && git push origin release'
              )
            }
            className="flex items-center gap-1 text-[11px] text-teal-600 dark:text-teal-400 hover:underline"
          >
            {copiedKey === 'tag-release' ? (
              <Check className="w-3 h-3" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span>{copiedKey === 'tag-release' ? 'Copied' : 'Copy Release Command'}</span>
          </button>
        </div>

        <pre className="p-3 rounded bg-[var(--surface-canvas)] border border-[var(--border-subtle)] font-mono text-[11.5px] text-[var(--text-primary)] leading-5 overflow-x-auto">
{`# 1. Bump VERSION & CHANGELOG.md, sync manifests, and push to the "release" branch:
npm run version:sync && git checkout -B release && git push origin release
#    GitHub Actions compares VERSION against Git tags & GitHub Release assets:
#    - Stops immediately if all artifacts for v<VERSION> are already published
#    - Otherwise builds ONLY missing targets (.dmg, .exe, .msi, .deb, .rpm, .AppImage, .flatpak, .vsix)
#    - Publishes tag, GitHub Release + CHANGELOG notes, Homebrew/AUR/Winget manifests,
#      VS Code Marketplace / Open VSX (when PAT secrets are set), and GitHub Pages
#      (project site + screenshots + docs + changelog + client-only /demo/ web app)

# 2. Or build native installers / GitHub Pages site locally:
./scripts/build-release.sh            # macOS (.dmg) or Linux (.deb, .rpm, .AppImage, .flatpak)
npm run tauri:build:win               # Windows (.exe NSIS + .msi WiX)
npm run pages:build                   # Static GitHub Pages site + docs + live /demo/ bundle`}
        </pre>

        <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-md bg-[var(--surface-canvas)] text-xs">
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">VERSION &amp; CHANGELOG.md</span>
            <span className="text-[var(--text-muted)] text-right">
              Single source of truth checked against tags, release assets &amp; release notes
            </span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">.github/workflows/release.yml</span>
            <span className="text-[var(--text-muted)] text-right">
              release-branch gatekeeper, incremental OS matrix, VSCE/Open VSX, Homebrew &amp; Pages
            </span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">scripts/release-tools.mjs</span>
            <span className="text-[var(--text-muted)] text-right">
              Manifest sync, CHANGELOG parser, package manifests &amp; GitHub Pages + /demo/ generator
            </span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">src-tauri/tauri.conf.json</span>
            <span className="text-[var(--text-muted)] text-right">
              Bundler metadata for .dmg, .exe (NSIS), .msi (WiX), .deb, .rpm &amp; .AppImage
            </span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">flatpak/dev.gitdrasil.app.yml</span>
            <span className="text-[var(--text-muted)] text-right">
              Flatpak manifest, .desktop entry &amp; AppStream MetaInfo for .flatpak bundles
            </span>
          </div>
          <div className="px-3 py-2 flex items-center justify-between gap-4">
            <span className="font-mono text-[var(--text-primary)]">scripts/build-release.sh</span>
            <span className="text-[var(--text-muted)] text-right">
              Local maintainer build &amp; SHA256SUMS staging script
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
