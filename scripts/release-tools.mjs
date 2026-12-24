#!/usr/bin/env node
/**
 * Gitdrasil release automation helper (zero external dependencies).
 *
 * Subcommands:
 *   sync                                                              Synchronize VERSION into all project manifests
 *   verify                                                            Verify all manifests match VERSION
 *   extract-notes <version> [out-file]                                Extract version section from CHANGELOG.md
 *   generate-manifests <ver> <repo> <sums> <outDir>                   Generate Homebrew, AUR, Winget & Flathub manifests
 *   generate-pages <ver> <repo> <sums> <notes> <outDir> [--demo-dir]  Generate full GitHub Pages website, docs, changelog, screenshots & web demo
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const SCREENSHOT_SLOTS = [
  {
    prefix: 'screenshot_commit_graph',
    dest: 'commit-graph.jpg',
    title: 'Multi-Lane Commit Graph & Diff Inspector',
    caption: 'Navigate parallel feature branches, right-click refs for fast checkout, reset, cherry-pick, or revert, and inspect staged diffs in one viewport.',
  },
  {
    prefix: 'screenshot_snapshot_explorer',
    dest: 'snapshot-explorer.jpg',
    title: 'Repository Snapshot Browser & Single-File History',
    caption: 'Switch to any branch, tag, or commit to browse the full directory tree at that exact state, then drill straight into any file’s summarized change history.',
  },
  {
    prefix: 'screenshot_merge_editor',
    dest: 'merge-editor.jpg',
    title: 'Three-Way Visual Merge Conflict Editor',
    caption: 'Compare current and incoming hunks side by side, accept or combine changes per block, and verify the resolved output before committing the merge.',
  },
  {
    prefix: 'screenshot_theme_studio',
    dest: 'theme-studio.jpg',
    title: 'Customizable Dark & Light Theme Studio',
    caption: 'Switch between curated dark and light templates, tune canvas, accent, and commit-lane palettes live, and import or export shareable JSON theme presets.',
  },
];

function readVersion() {
  const versionPath = path.join(ROOT, 'VERSION');
  if (!fs.existsSync(versionPath)) {
    throw new Error('VERSION file not found at repository root.');
  }
  const version = fs.readFileSync(versionPath, 'utf8').trim();
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid semantic version in VERSION: "${version}"`);
  }
  return version;
}

function updateJsonVersion(relPath, version, dryRun = false) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return { relPath, skipped: true };
  const raw = fs.readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(raw);
  const current = parsed.version;
  if (current === version) {
    return { relPath, current, expected: version, matched: true };
  }
  if (!dryRun) {
    const updated = raw.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`);
    fs.writeFileSync(fullPath, updated, 'utf8');
  }
  return { relPath, current, expected: version, matched: false };
}

function updateCargoVersion(relPath, version, dryRun = false) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return { relPath, skipped: true };
  const raw = fs.readFileSync(fullPath, 'utf8');
  const match = raw.match(/(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m);
  const current = match ? match[2] : null;
  if (current === version) {
    return { relPath, current, expected: version, matched: true };
  }
  if (!dryRun && match) {
    const updated = raw.replace(
      /(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m,
      `$1${version}$3`
    );
    fs.writeFileSync(fullPath, updated, 'utf8');
  }
  return { relPath, current, expected: version, matched: false };
}

function updateMetainfoVersion(relPath, version, dryRun = false) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) return { relPath, skipped: true };
  const raw = fs.readFileSync(fullPath, 'utf8');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasRelease = new RegExp(`<release\\s+version="${escaped}"`).test(raw);
  if (hasRelease) {
    return { relPath, current: version, expected: version, matched: true };
  }
  if (!dryRun) {
    const today = new Date().toISOString().slice(0, 10);
    const entry = `    <release version="${version}" date="${today}">\n      <description>\n        <p>Gitdrasil v${version} cross-platform release.</p>\n      </description>\n    </release>\n`;
    const updated = raw.replace(/<releases>\s*\n/, `<releases>\n${entry}`);
    fs.writeFileSync(fullPath, updated, 'utf8');
  }
  return { relPath, current: 'missing-entry', expected: version, matched: false };
}

function runSyncOrVerify(mode) {
  const version = readVersion();
  const dryRun = mode === 'verify';
  const results = [
    updateJsonVersion('package.json', version, dryRun),
    updateJsonVersion('src-tauri/tauri.conf.json', version, dryRun),
    updateCargoVersion('src-tauri/Cargo.toml', version, dryRun),
    updateJsonVersion('vscode-extension/package.json', version, dryRun),
    updateMetainfoVersion('flatpak/dev.gitdrasil.app.metainfo.xml', version, dryRun),
  ];

  let mismatched = 0;
  for (const r of results) {
    if (r.skipped) continue;
    if (r.matched) {
      console.log(`[ok]   ${r.relPath} -> ${r.expected}`);
    } else if (dryRun) {
      mismatched += 1;
      console.error(`[diff] ${r.relPath} has "${r.current}" (expected "${r.expected}")`);
    } else {
      console.log(`[sync] ${r.relPath}: ${r.current} -> ${r.expected}`);
    }
  }

  if (dryRun && mismatched > 0) {
    console.error(`\n${mismatched} manifest(s) differ from VERSION (${version}). Run: npm run version:sync`);
    process.exit(1);
  }
  console.log(`\nVERSION ${version} ${dryRun ? 'verified' : 'synced'} across all manifests.`);
}

function extractChangelogNotes(version) {
  const changelogPath = path.join(ROOT, 'CHANGELOG.md');
  if (!fs.existsSync(changelogPath)) {
    return `Release v${version}`;
  }
  const content = fs.readFileSync(changelogPath, 'utf8');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingRe = new RegExp(`^##\\s+\\[?v?${escaped}\\]?.*$`, 'm');
  const match = headingRe.exec(content);
  if (!match) {
    return `Release v${version} — see repository commit history for details.`;
  }
  const startIdx = match.index + match[0].length;
  const rest = content.slice(startIdx);
  const nextHeading = rest.search(/^##\s+/m);
  const section = (nextHeading === -1 ? rest : rest.slice(0, nextHeading)).trim();
  return section || `Release v${version}`;
}

function parseChecksums(checksumsPath) {
  const map = new Map();
  if (!checksumsPath || !fs.existsSync(checksumsPath)) return map;
  const lines = fs.readFileSync(checksumsPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      const hash = parts[0];
      const file = parts.slice(1).join(' ').replace(/^\*/, '');
      map.set(file, hash);
    }
  }
  return map;
}

function generatePackageManifests(version, repoSlug, checksumsPath, outDir) {
  const tag = `v${version}`;
  const sums = parseChecksums(checksumsPath);
  const baseUrl = `https://github.com/${repoSlug}/releases/download/${tag}`;
  fs.mkdirSync(outDir, { recursive: true });

  const dmgSha = sums.get('Gitdrasil-macos-universal.dmg') || 'REPLACE_WITH_SHA256';
  const homebrewCask = `cask "gitdrasil" do
  version "${version}"
  sha256 "${dmgSha}"

  url "${baseUrl}/Gitdrasil-macos-universal.dmg"
  name "Gitdrasil"
  desc "Open-source cross-platform visual Git client"
  homepage "https://github.com/${repoSlug}"

  depends_on macos: ">= :monterey"

  app "Gitdrasil.app"

  zap trash: [
    "~/Library/Application Support/dev.gitdrasil.app",
    "~/Library/Caches/dev.gitdrasil.app",
    "~/Library/Preferences/dev.gitdrasil.app.plist",
  ]
end
`;
  fs.writeFileSync(path.join(outDir, 'gitdrasil.rb'), homebrewCask, 'utf8');

  const appImageX64Sha = sums.get('Gitdrasil-linux-x64.AppImage') || 'SKIP';
  const appImageArm64Sha = sums.get('Gitdrasil-linux-arm64.AppImage') || 'SKIP';
  const pkgbuild = `# Maintainer: Gitdrasil Contributors
pkgname=gitdrasil-bin
pkgver=${version}
pkgrel=1
pkgdesc="Open-source cross-platform visual Git client"
arch=('x86_64' 'aarch64')
url="https://github.com/${repoSlug}"
license=('MPL-2.0')
depends=('gtk3' 'webkit2gtk-4.1' 'openssl')
provides=('gitdrasil')
conflicts=('gitdrasil')
options=('!strip')
source_x86_64=("Gitdrasil-${version}-x64.AppImage::${baseUrl}/Gitdrasil-linux-x64.AppImage")
source_aarch64=("Gitdrasil-${version}-arm64.AppImage::${baseUrl}/Gitdrasil-linux-arm64.AppImage")
sha256sums_x86_64=('${appImageX64Sha}')
sha256sums_aarch64=('${appImageArm64Sha}')

package() {
  local appimage="Gitdrasil-\${pkgver}-x64.AppImage"
  if [ "\$CARCH" = "aarch64" ]; then
    appimage="Gitdrasil-\${pkgver}-arm64.AppImage"
  fi
  install -Dm755 "\${srcdir}/\${appimage}" "\${pkgdir}/usr/bin/gitdrasil"
}
`;
  fs.writeFileSync(path.join(outDir, 'PKGBUILD'), pkgbuild, 'utf8');

  const exeSha = (sums.get('Gitdrasil-windows-x64-setup.exe') || '').toUpperCase() || 'REPLACE_WITH_SHA256';
  const msiSha = (sums.get('Gitdrasil-windows-x64.msi') || '').toUpperCase() || 'REPLACE_WITH_SHA256';
  const arm64ExeSha = (sums.get('Gitdrasil-windows-arm64-setup.exe') || '').toUpperCase() || 'REPLACE_WITH_SHA256';
  const wingetManifest = `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.1.6.0.schema.json
PackageIdentifier: Gitdrasil.Gitdrasil
PackageVersion: ${version}
Platform:
  - Windows.Desktop
MinimumOSVersion: 10.0.17763.0
InstallModes:
  - interactive
  - silent
Installers:
  - Architecture: x64
    InstallerType: nullsoft
    Scope: user
    InstallerUrl: ${baseUrl}/Gitdrasil-windows-x64-setup.exe
    InstallerSha256: ${exeSha}
  - Architecture: x64
    InstallerType: wix
    Scope: machine
    InstallerUrl: ${baseUrl}/Gitdrasil-windows-x64.msi
    InstallerSha256: ${msiSha}
  - Architecture: arm64
    InstallerType: nullsoft
    Scope: user
    InstallerUrl: ${baseUrl}/Gitdrasil-windows-arm64-setup.exe
    InstallerSha256: ${arm64ExeSha}
ManifestType: installer
ManifestVersion: 1.6.0
`;
  fs.writeFileSync(path.join(outDir, 'Gitdrasil.Gitdrasil.installer.yaml'), wingetManifest, 'utf8');

  const flatpakX64Sha = sums.get('Gitdrasil-linux-x64.flatpak') || 'REPLACE_WITH_SHA256';
  const flatpakArm64Sha = sums.get('Gitdrasil-linux-arm64.flatpak') || 'REPLACE_WITH_SHA256';
  const flathubNotes = `# Flathub / Flatpak Release Summary — Gitdrasil v${version}

- **App ID**: \`dev.gitdrasil.app\`
- **Manifest**: \`flatpak/dev.gitdrasil.app.yml\`
- **x64 Bundle**: ${baseUrl}/Gitdrasil-linux-x64.flatpak (\`sha256: ${flatpakX64Sha}\`)
- **ARM64 Bundle**: ${baseUrl}/Gitdrasil-linux-arm64.flatpak (\`sha256: ${flatpakArm64Sha}\`)

\`\`\`bash
flatpak install --user ./Gitdrasil-linux-x64.flatpak
flatpak run dev.gitdrasil.app
\`\`\`
`;
  fs.writeFileSync(path.join(outDir, 'flathub-release-summary.md'), flathubNotes, 'utf8');

  console.log(`Generated package manifests in ${outDir}/ (gitdrasil.rb, PKGBUILD, Winget YAML, Flathub summary).`);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function markdownToBasicHtml(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  let inList = false;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^###\s+/.test(line)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h3>${escapeHtml(line.replace(/^###\s+/, ''))}</h3>`);
    } else if (/^##\s+/.test(line)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h2>${escapeHtml(line.replace(/^##\s+/, ''))}</h2>`);
    } else if (/^#\s+/.test(line)) {
      if (inList) { out.push('</ul>'); inList = false; }
      out.push(`<h1>${escapeHtml(line.replace(/^#\s+/, ''))}</h1>`);
    } else if (/^-\s+/.test(line)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      const item = escapeHtml(line.replace(/^-\s+/, ''))
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
      out.push(`<li>${item}</li>`);
    } else if (line.trim() === '') {
      if (inList) { out.push('</ul>'); inList = false; }
    } else {
      if (inList) { out.push('</ul>'); inList = false; }
      const p = escapeHtml(line)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/`([^`]+)`/g, '<code>$1</code>');
      out.push(`<p>${p}</p>`);
    }
  }
  if (inList) out.push('</ul>');
  return out.join('\n');
}

function copyScreenshots(outDir) {
  const imgSrcDir = path.join(ROOT, 'src/assets/images');
  const imgDestDir = path.join(outDir, 'screenshots');
  fs.mkdirSync(imgDestDir, { recursive: true });
  const files = fs.existsSync(imgSrcDir) ? fs.readdirSync(imgSrcDir) : [];

  return SCREENSHOT_SLOTS.map((slot) => {
    const match = files
      .filter((f) => f.startsWith(slot.prefix) && /\.(jpg|jpeg|png|webp)$/i.test(f))
      .sort()
      .pop();
    if (match) {
      fs.copyFileSync(path.join(imgSrcDir, match), path.join(imgDestDir, slot.dest));
      return { ...slot, src: `./screenshots/${slot.dest}`, exists: true };
    }
    return { ...slot, src: '', exists: false };
  });
}

function generateGitHubPages(version, repoSlug, checksumsPath, notesPath, outDir, demoDir) {
  const tag = `v${version}`;
  const sums = parseChecksums(checksumsPath);
  const baseUrl = `https://github.com/${repoSlug}/releases/download/${tag}`;
  const releaseUrl = `https://github.com/${repoSlug}/releases/tag/${tag}`;
  const repoUrl = `https://github.com/${repoSlug}`;
  const notes = notesPath && fs.existsSync(notesPath)
    ? fs.readFileSync(notesPath, 'utf8')
    : extractChangelogNotes(version);
  const fullChangelog = fs.existsSync(path.join(ROOT, 'CHANGELOG.md'))
    ? fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
    : `# Changelog\n\n## [${version}]\n\n${notes}`;

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  // Copy favicons and app icons into GitHub Pages root
  const iconCopies = [
    ['public/favicon.svg', 'favicon.svg'],
    ['public/logo-dark.svg', 'logo-dark.svg'],
    ['public/logo-light.svg', 'logo-light.svg'],
    ['public/favicon.ico', 'favicon.ico'],
    ['public/favicon-32x32.png', 'favicon-32x32.png'],
    ['public/apple-touch-icon.png', 'apple-touch-icon.png'],
    ['src-tauri/icons/128x128.png', 'icon-128.png'],
    ['src-tauri/icons/icon.png', 'icon-512.png'],
  ];
  for (const [srcRel, destName] of iconCopies) {
    const srcAbs = path.join(ROOT, srcRel);
    if (fs.existsSync(srcAbs)) {
      fs.copyFileSync(srcAbs, path.join(outDir, destName));
    }
  }

  const screenshots = copyScreenshots(outDir);

  let hasWebDemo = false;
  if (demoDir && fs.existsSync(demoDir)) {
    const demoDest = path.join(outDir, 'demo');
    fs.rmSync(demoDest, { recursive: true, force: true });
    fs.cpSync(demoDir, demoDest, { recursive: true });
    hasWebDemo = true;
  }

  const downloads = [
    { os: 'macos', label: 'macOS Universal', format: '.dmg · .zip', arch: 'Apple Silicon & Intel', file: 'Gitdrasil-macos-universal.dmg', cmd: 'Open .dmg and drag Gitdrasil.app to Applications' },
    { os: 'windows', label: 'Windows x64 Setup', format: '.exe (NSIS)', arch: 'x64 (Windows 10/11)', file: 'Gitdrasil-windows-x64-setup.exe', cmd: 'Run Gitdrasil-windows-x64-setup.exe' },
    { os: 'windows', label: 'Windows x64 MSI', format: '.msi (WiX)', arch: 'x64 Enterprise / Silent', file: 'Gitdrasil-windows-x64.msi', cmd: 'msiexec /i Gitdrasil-windows-x64.msi' },
    { os: 'windows', label: 'Windows ARM64', format: '.exe (NSIS) · .zip', arch: 'ARM64 (Windows 11 ARM)', file: 'Gitdrasil-windows-arm64-setup.exe', cmd: 'Run Gitdrasil-windows-arm64-setup.exe' },
    { os: 'linux', label: 'Debian / Ubuntu / Mint', format: '.deb', arch: 'x64 & ARM64', file: 'Gitdrasil-linux-x64.deb', cmd: 'sudo apt install ./Gitdrasil-linux-x64.deb' },
    { os: 'linux', label: 'Fedora / RHEL / SUSE', format: '.rpm', arch: 'x64 & ARM64', file: 'Gitdrasil-linux-x64.rpm', cmd: 'sudo dnf install ./Gitdrasil-linux-x64.rpm' },
    { os: 'linux', label: 'Universal Linux', format: '.AppImage', arch: 'x64 & ARM64', file: 'Gitdrasil-linux-x64.AppImage', cmd: 'chmod +x Gitdrasil-linux-x64.AppImage && ./Gitdrasil-linux-x64.AppImage' },
    { os: 'linux', label: 'Linux Flatpak', format: '.flatpak', arch: 'x64 & ARM64 Sandboxed', file: 'Gitdrasil-linux-x64.flatpak', cmd: 'flatpak install --user ./Gitdrasil-linux-x64.flatpak && flatpak run dev.gitdrasil.app' },
    { os: 'editor', label: 'VS Code Extension', format: '.vsix', arch: 'VS Code & Open VSX', file: 'gitdrasil-vscode.vsix', cmd: 'code --install-extension gitdrasil-vscode.vsix' },
  ]
    .filter((d) => (sums.size > 0 ? sums.has(d.file) : d.os !== 'macos'))
    .map((d) => ({
      ...d,
      url: `${baseUrl}/${d.file}`,
      sha256: sums.get(d.file) || null,
    }));

  const releasesJson = {
    name: 'Gitdrasil',
    version,
    tag,
    repository: repoSlug,
    releaseUrl,
    demoUrl: hasWebDemo ? './demo/' : null,
    docsUrl: './docs.html',
    changelogUrl: './changelog.html',
    publishedAt: new Date().toISOString(),
    checksumsUrl: `${baseUrl}/SHA256SUMS.txt`,
    downloads,
  };
  fs.writeFileSync(path.join(outDir, 'releases.json'), JSON.stringify(releasesJson, null, 2), 'utf8');

  const sharedCss = `
    @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');
    :root {
      color-scheme: dark;
      --bg: #0b1120;
      --surface: #111a2e;
      --surface-alt: #16213a;
      --border: #23324d;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #14b8a6;
      --accent-strong: #0d9488;
      --accent-hover: #0f766e;
    }
    html[data-theme="light"] {
      color-scheme: light;
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-alt: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #0f766e;
      --accent-strong: #0d9488;
      --accent-hover: #115e59;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      font-family: 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
      font-size: 16px;
      letter-spacing: 0.005em;
    }
    code, pre, .mono {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
      font-variant-numeric: tabular-nums;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .container { max-width: 1180px; margin: 0 auto; padding: 0 24px; }

    /* Top Bar Contract: 3 clean zones separated by gap-8 */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      background: color-mix(in srgb, var(--bg) 90%, transparent);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 32px;
      height: 76px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      font-size: 24px;
      font-weight: 800;
      letter-spacing: -0.025em;
      color: var(--text);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .brand img {
      width: 40px;
      height: 40px;
      display: block;
    }
    .brand .brand-logo-light { display: none; }
    html[data-theme="light"] .brand .brand-logo-dark { display: none; }
    html[data-theme="light"] .brand .brand-logo-light { display: block; }
    .brand:hover { text-decoration: none; }
    .nav-links {
      display: flex;
      align-items: center;
      gap: 24px;
      font-size: 14px;
      font-weight: 500;
    }
    .nav-links a {
      color: var(--muted);
      white-space: nowrap;
      flex-shrink: 0;
      transition: color 160ms ease;
    }
    .nav-links a:hover, .nav-links a.active { color: var(--text); text-decoration: none; }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 10px 18px;
      border-radius: 8px;
      background: var(--accent-strong);
      color: #ffffff;
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
      border: none;
      cursor: pointer;
      transition: background 160ms ease, transform 160ms ease;
    }
    .btn-primary:hover { background: var(--accent-hover); text-decoration: none; }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 10px 18px;
      border-radius: 8px;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      font-size: 14px;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      transition: border-color 160ms ease;
    }
    .btn-secondary:hover { border-color: var(--accent); text-decoration: none; }

    /* Hero */
    .hero { padding: 64px 0 48px; }
    .meta-line {
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 16px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .hero h1 {
      margin: 0 0 18px;
      font-size: clamp(2.25rem, 4.4vw, 3.65rem);
      line-height: 1.1;
      letter-spacing: -0.03em;
      text-wrap: balance;
      max-width: 18ch;
    }
    .hero-sub {
      margin: 0 0 28px;
      font-size: 18px;
      color: var(--muted);
      max-width: 62ch;
    }
    .hero-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-bottom: 40px;
    }
    .hero-frame {
      border-radius: 12px;
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .hero-frame img {
      display: block;
      width: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      cursor: zoom-in;
    }

    /* Sections */
    section.block { padding: 64px 0; border-top: 1px solid var(--border); }
    .section-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      margin-bottom: 32px;
    }
    .section-head h2 {
      margin: 0;
      font-size: clamp(1.5rem, 2.5vw, 2.1rem);
      letter-spacing: -0.02em;
    }
    .section-head p { margin: 8px 0 0; color: var(--muted); max-width: 60ch; }

    /* Embedded Web Demo */
    .demo-shell {
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface);
      overflow: hidden;
    }
    .demo-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 20px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-alt);
      font-size: 13px;
    }
    .demo-stage {
      width: 100%;
      min-height: 620px;
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg);
    }
    .demo-stage iframe {
      width: 100%;
      height: 700px;
      border: 0;
      display: block;
    }
    .demo-placeholder {
      text-align: center;
      padding: 48px 24px;
      max-width: 540px;
    }
    .demo-placeholder h3 { margin: 0 0 10px; font-size: 20px; }
    .demo-placeholder p { margin: 0 0 24px; color: var(--muted); font-size: 15px; }

    /* Compare Grid */
    .compare-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 24px;
      margin-top: 28px;
    }
    .compare-card {
      padding: 24px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
    }
    .compare-card h3 { margin: 0 0 10px; font-size: 17px; }
    .compare-card ul { margin: 0; padding-left: 18px; color: var(--muted); font-size: 14.5px; }
    .compare-card li { margin-bottom: 6px; }

    /* Screenshots Bento */
    .shot-grid {
      display: grid;
      grid-template-columns: repeat(12, 1fr);
      gap: 24px;
    }
    .shot-card {
      grid-column: span 6;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .shot-card.wide { grid-column: span 7; }
    .shot-card.narrow { grid-column: span 5; }
    .shot-card img {
      width: 100%;
      aspect-ratio: 16 / 9;
      object-fit: cover;
      display: block;
      border-bottom: 1px solid var(--border);
      cursor: zoom-in;
    }
    .shot-body { padding: 20px; }
    .shot-body h3 { margin: 0 0 8px; font-size: 17px; }
    .shot-body p { margin: 0; color: var(--muted); font-size: 14.5px; }

    /* Downloads Grouped by OS Family */
    .dl-groups {
      display: flex;
      flex-direction: column;
      gap: 32px;
    }
    .dl-group {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .dl-group-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px 16px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .dl-group-title-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .dl-group-head h3 {
      margin: 0;
      font-size: 17px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .dl-group-sub {
      font-size: 13px;
      color: var(--muted);
    }
    .dl-group-badge {
      display: none;
      font-size: 11px;
      font-weight: 600;
      color: var(--accent);
      background: color-mix(in srgb, var(--accent) 14%, transparent);
      border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
      padding: 2px 8px;
      border-radius: 5px;
    }
    .dl-group.is-detected .dl-group-badge { display: inline-flex; }
    .dl-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 18px;
    }
    .dl-card {
      min-width: 0;
      overflow: hidden;
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--surface);
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 14px;
    }
    .dl-card.recommended {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 25%, transparent);
    }
    .dl-head { min-width: 0; }
    .dl-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .dl-top h3 {
      margin: 0;
      font-size: 16px;
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
    }
    .dl-fmt {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--accent);
      background: color-mix(in srgb, var(--accent) 12%, transparent);
      border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
      padding: 2px 8px;
      border-radius: 5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .dl-arch {
      font-size: 13px;
      color: var(--muted);
      margin-top: 4px;
    }
    .dl-meta {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
    }
    .dl-cmd-row {
      display: flex;
      align-items: center;
      gap: 6px;
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 8px 6px 10px;
      min-width: 0;
    }
    .dl-cmd {
      flex: 1;
      min-width: 0;
      font-size: 11.5px;
      color: var(--muted);
      overflow-x: auto;
      white-space: nowrap;
      scrollbar-width: none;
    }
    .dl-cmd::-webkit-scrollbar { display: none; }
    .dl-copy {
      flex-shrink: 0;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--muted);
      border-radius: 5px;
      padding: 3px 7px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      transition: color 140ms ease, border-color 140ms ease;
    }
    .dl-copy:hover { color: var(--text); border-color: var(--accent); }
    .dl-file {
      font-size: 11.5px;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dl-sha {
      font-size: 11px;
      color: var(--muted);
      opacity: 0.8;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dl-btn {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      padding: 10px 14px;
      font-size: 13.5px;
    }

    /* Docs layout */
    .docs-layout {
      display: grid;
      grid-template-columns: 240px 1fr;
      gap: 40px;
      padding: 48px 0 72px;
      align-items: start;
    }
    .docs-toc {
      position: sticky;
      top: 88px;
      font-size: 14px;
      border-right: 1px solid var(--border);
      padding-right: 20px;
    }
    .docs-toc a {
      display: block;
      padding: 6px 0;
      color: var(--muted);
    }
    .docs-toc a:hover { color: var(--text); text-decoration: none; }
    .prose h1 { margin: 0 0 12px; font-size: 32px; letter-spacing: -0.02em; }
    .prose h2 { margin: 40px 0 12px; font-size: 22px; padding-top: 16px; border-top: 1px solid var(--border); }
    .prose h3 { margin: 24px 0 8px; font-size: 17px; }
    .prose p, .prose li { color: var(--muted); max-width: 72ch; }
    .prose strong { color: var(--text); }
    .prose pre {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      overflow-x: auto;
      font-size: 13px;
      color: var(--text);
      line-height: 1.55;
    }
    .prose code {
      background: var(--surface-alt);
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 13px;
      color: var(--text);
    }
    .prose pre code { background: transparent; padding: 0; }
    .prose table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0;
      font-size: 14px;
    }
    .prose th, .prose td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .prose th { color: var(--text); font-weight: 600; }
    .prose td { color: var(--muted); }

    /* Lightbox */
    .lightbox {
      position: fixed;
      inset: 0;
      z-index: 80;
      background: rgba(2, 6, 23, 0.88);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .lightbox.open { display: flex; }
    .lightbox-inner {
      max-width: 1200px;
      width: 100%;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .lightbox-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 18px;
      border-bottom: 1px solid var(--border);
      font-size: 14px;
      font-weight: 600;
    }
    .lightbox img { width: 100%; display: block; max-height: 78vh; object-fit: contain; background: #020617; }

    footer {
      border-top: 1px solid var(--border);
      padding: 36px 0 48px;
      color: var(--muted);
      font-size: 13.5px;
    }
    .footer-inner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .footer-links { display: flex; flex-wrap: wrap; gap: 20px; }

    @media (max-width: 860px) {
      .nav-links { display: none; }
      .shot-card, .shot-card.wide, .shot-card.narrow { grid-column: span 12; }
      .docs-layout { grid-template-columns: 1fr; }
      .docs-toc { position: static; border-right: 0; border-bottom: 1px solid var(--border); padding: 0 0 16px; }
    }
  `;

  const headIconsHtml = `  <link rel="icon" type="image/svg+xml" href="./favicon.svg?v=0.3.2" />
  <link rel="icon" type="image/png" sizes="128x128" href="./icon-128.png?v=0.3.2" />
  <link rel="icon" type="image/png" sizes="32x32" href="./favicon-32x32.png?v=0.3.2" />
  <link rel="icon" href="./favicon.ico?v=0.3.2" sizes="any" />
  <link rel="apple-touch-icon" href="./apple-touch-icon.png?v=0.3.2" />`;

  const renderTopbar = (active) => `
    <header class="topbar">
      <div class="container topbar-inner">
        <a href="./index.html" class="brand"><img src="./logo-dark.svg?v=0.3.2" class="brand-logo-dark" alt="" width="40" height="40" /><img src="./logo-light.svg?v=0.3.2" class="brand-logo-light" alt="" width="40" height="40" /><span>Gitdrasil</span></a>
        <nav class="nav-links" aria-label="Primary">
          <a href="./index.html#screenshots" class="${active === 'home' ? 'active' : ''}">Screenshots</a>
          <a href="./index.html#demo">Web Demo</a>
          <a href="./docs.html" class="${active === 'docs' ? 'active' : ''}">Docs</a>
          <a href="./changelog.html" class="${active === 'changelog' ? 'active' : ''}">Changelog</a>
          <a href="./index.html#downloads">Downloads</a>
        </nav>
        <a href="${hasWebDemo ? './demo/' : './index.html#downloads'}" class="btn-primary">${hasWebDemo ? 'Launch Web Demo' : `Download ${escapeHtml(tag)}`}</a>
      </div>
    </header>
  `;

  const renderFooter = () => `
    <footer>
      <div class="container footer-inner">
        <div>Gitdrasil ${escapeHtml(tag)} · Open-source MPL-2.0 · Free for private &amp; public repositories · Built with React, TypeScript, Tauri v2 &amp; Rust</div>
        <div class="footer-links">
          <a href="./index.html">Home</a>
          ${hasWebDemo ? '<a href="./demo/">Live Web Demo</a>' : ''}
          <a href="./docs.html">Documentation</a>
          <a href="./changelog.html">Changelog</a>
          <a href="./releases.json">releases.json</a>
          <a href="${escapeHtml(repoUrl)}">GitHub</a>
          <button type="button" id="theme-toggle" style="background:none;border:0;color:var(--accent);cursor:pointer;font:inherit;padding:0;">Switch Light/Dark</button>
        </div>
      </div>
    </footer>
    <script>
      (function () {
        var root = document.documentElement;
        var saved = localStorage.getItem('gitdrasil-site-theme');
        if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
        var btn = document.getElementById('theme-toggle');
        if (btn) {
          btn.addEventListener('click', function () {
            var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
            root.setAttribute('data-theme', next);
            localStorage.setItem('gitdrasil-site-theme', next);
          });
        }
      })();
    </script>
  `;

  const heroShot = screenshots[0];
  const galleryHtml = screenshots
    .map((shot, idx) => {
      const spanClass = idx === 0 || idx === 3 ? 'wide' : 'narrow';
      return `<article class="shot-card ${spanClass}">
        ${
          shot.exists
            ? `<img src="${escapeHtml(shot.src)}" alt="${escapeHtml(shot.title)}" loading="lazy" data-lightbox-title="${escapeHtml(shot.title)}" />`
            : ''
        }
        <div class="shot-body">
          <h3>0${idx + 1}. ${escapeHtml(shot.title)}</h3>
          <p>${escapeHtml(shot.caption)}</p>
        </div>
      </article>`;
    })
    .join('\n');

  const osFamilyMeta = [
    { os: 'windows', title: 'Windows', subtitle: 'Windows 10 / 11 · x64 & ARM64 installers' },
    { os: 'linux', title: 'Linux', subtitle: 'Debian/Ubuntu, Fedora/RHEL, AppImage & Flatpak' },
    { os: 'macos', title: 'macOS', subtitle: 'Apple Silicon & Intel universal bundle' },
    { os: 'editor', title: 'Editor Extensions', subtitle: 'VS Code & Open VSX sidebar integration' },
  ];

  const renderDownloadCard = (d) => {
    const extMatch = d.file.match(/(\.[A-Za-z0-9]+)$/);
    const shortExt = extMatch ? extMatch[1] : d.format.split(/\s+/)[0];
    return `<article class="dl-card" data-os="${escapeHtml(d.os)}">
        <div class="dl-head">
          <div class="dl-top">
            <h3 title="${escapeHtml(d.label)}">${escapeHtml(d.label)}</h3>
            <span class="dl-fmt mono">${escapeHtml(d.format)}</span>
          </div>
          <div class="dl-arch">${escapeHtml(d.arch)}</div>
        </div>
        <div class="dl-meta">
          <div class="dl-cmd-row">
            <code class="dl-cmd mono" title="${escapeHtml(d.cmd)}">${escapeHtml(d.cmd)}</code>
            <button type="button" class="dl-copy" data-copy="${escapeHtml(d.cmd)}" aria-label="Copy install command">Copy</button>
          </div>
          <div class="dl-file mono" title="${escapeHtml(d.file)}">${escapeHtml(d.file)}</div>
          ${d.sha256 ? `<div class="dl-sha mono" title="SHA-256: ${escapeHtml(d.sha256)}">SHA-256: ${escapeHtml(d.sha256.slice(0, 20))}…</div>` : ''}
        </div>
        <a class="btn-primary dl-btn" href="${escapeHtml(d.url)}" title="Download ${escapeHtml(d.file)}">Download ${escapeHtml(shortExt)}</a>
      </article>`;
  };

  const downloadsHtml = osFamilyMeta
    .map((group) => {
      const items = downloads.filter((d) => d.os === group.os);
      if (items.length === 0) return '';
      return `<div class="dl-group" data-os-group="${escapeHtml(group.os)}">
        <div class="dl-group-head">
          <div class="dl-group-title-wrap">
            <h3>${escapeHtml(group.title)}</h3>
            <span class="dl-group-badge mono">Detected OS</span>
          </div>
          <span class="dl-group-sub">${escapeHtml(group.subtitle)}</span>
        </div>
        <div class="dl-grid">
          ${items.map(renderDownloadCard).join('\n')}
        </div>
      </div>`;
    })
    .filter(Boolean)
    .join('\n');

  // 1. General Project Homepage (index.html)
  const indexHtml = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Gitdrasil ${escapeHtml(tag)} — Open-Source Visual Git Client (Free for Private Repos)</title>
  <meta name="description" content="Open-source MPL-2.0 visual Git client — 100% free for private, commercial, and self-hosted repositories. Multi-lane commit graph, 3-way merge editor, repository snapshot browser, single-file history, and VS Code extension." />
${headIconsHtml}
  <style>${sharedCss}</style>
</head>
<body>
  ${renderTopbar('home')}

  <main>
    <section class="hero">
      <div class="container">
        <div class="meta-line">
          <span class="mono">${escapeHtml(tag)}</span>
          <span aria-hidden="true">·</span>
          <span>Open-source MPL-2.0</span>
          <span aria-hidden="true">·</span>
          <strong style="color:var(--accent);">Free for private &amp; public repos</strong>
          <span aria-hidden="true">·</span>
          <span>Windows, Linux, macOS, VS Code &amp; Browser Demo</span>
        </div>
        <h1>Visual Git for branches, history, and merges.</h1>
        <p class="hero-sub">
          Gitdrasil combines a multi-lane commit graph, 3-way merge conflict editor, repository snapshot preview,
          and summarized single-file Git history in a fast desktop client and client-only browser sandbox —
          <strong style="color:var(--text);">100% free for private, commercial, and self-hosted repositories</strong> with no accounts, paywalls, or seat limits.
        </p>
        <div class="hero-actions">
          ${
            hasWebDemo
              ? '<a href="./demo/" class="btn-primary">Launch Interactive Web Demo</a>'
              : `<a href="#downloads" class="btn-primary">Download ${escapeHtml(tag)}</a>`
          }
          <a href="#downloads" class="btn-secondary">Download Desktop Installers</a>
          <a href="./docs.html" class="btn-secondary">Read Documentation</a>
        </div>
        ${
          heroShot && heroShot.exists
            ? `<div class="hero-frame">
                <img src="${escapeHtml(heroShot.src)}" alt="Gitdrasil visual Git commit graph workspace" data-lightbox-title="${escapeHtml(heroShot.title)}" />
              </div>`
            : ''
        }
      </div>
    </section>

    <section class="block" id="screenshots">
      <div class="container">
        <div class="section-head">
          <div>
            <h2>Interface &amp; Core Capabilities</h2>
            <p>Click any screenshot to inspect full-size. Every workspace view runs identically across desktop and web.</p>
          </div>
          <a href="./docs.html#workflows" class="mono" style="font-size:13px;">Explore full workflow docs &rarr;</a>
        </div>
        <div class="shot-grid">
          ${galleryHtml}
        </div>
      </div>
    </section>

    <section class="block" id="demo">
      <div class="container">
        <div class="section-head">
          <div>
            <h2>Live Client-Only Web Demo</h2>
            <p>
              Gitdrasil’s React workbench includes an in-browser Git engine so you can test branching, rebasing,
              3-way conflict resolution, snapshots, file history, and Theme Studio directly on GitHub Pages with zero backend.
            </p>
          </div>
          ${hasWebDemo ? '<a href="./demo/" target="_blank" rel="noreferrer" class="btn-secondary">Open Fullscreen Demo &nearr;</a>' : ''}
        </div>

        <div class="demo-shell">
          <div class="demo-toolbar">
            <span class="mono">gitdrasil.web-demo · ${escapeHtml(tag)} · 100% client-side sandbox</span>
            <div style="display:flex;gap:10px;align-items:center;">
              ${
                hasWebDemo
                  ? `<button type="button" id="load-inline-demo" class="btn-primary" style="padding:6px 14px;font-size:13px;">Load Interactive Demo</button>
                     <a href="./demo/" class="btn-secondary" style="padding:6px 14px;font-size:13px;">Fullscreen</a>`
                  : `<a href="${escapeHtml(releaseUrl)}" class="btn-secondary" style="padding:6px 14px;font-size:13px;">View Release</a>`
              }
            </div>
          </div>
          <div class="demo-stage" id="demo-stage">
            <div class="demo-placeholder">
              <h3>Try Gitdrasil Right in Your Browser</h3>
              <p>
                Initialize a fresh repository or import a local folder right inside your browser to try branching,
                staging, snapshots, 3-way merge resolution, and custom dark/light themes with zero installation.
              </p>
              ${
                hasWebDemo
                  ? '<button type="button" id="load-inline-demo-cta" class="btn-primary">Start Interactive Web Demo</button>'
                  : `<a href="#downloads" class="btn-primary">Download Native App</a>`
              }
            </div>
          </div>
        </div>

        <div class="compare-grid">
          <div class="compare-card">
            <h3>Web Demo (GitHub Pages — Client-Only)</h3>
            <ul>
              <li>Runs completely inside the browser using the built-in in-memory Git engine.</li>
              <li>Full commit graph, right-click ref menus, snapshot browser, file history, 3-way merge editor, and Theme Studio.</li>
              <li>No installation, no server, and safe experimentation with instant repository reset.</li>
            </ul>
          </div>
          <div class="compare-card">
            <h3>Native Desktop App (Tauri v2 + Rust) &amp; VS Code Extension</h3>
            <ul>
              <li><strong style="color:var(--text);">Free for private &amp; commercial repos</strong> — full MPL-2.0 open source with no Pro paywall, no forced account, and no seat limits.</li>
              <li>Operates directly on real local Git repositories via libgit2 and native OS filesystem dialogs.</li>
              <li>Stores OAuth2 tokens and SSH keys in macOS Keychain, Windows Credential Manager, or Linux Secret Service.</li>
              <li>Ships as signed-ready .exe, .msi, .deb, .rpm, .AppImage, .flatpak, .dmg, and .vsix packages.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="block" id="downloads">
      <div class="container">
        <div class="section-head">
          <div>
            <h2>Download Gitdrasil ${escapeHtml(tag)}</h2>
            <p>100% free for private, personal, and commercial repositories. Built automatically on the <code class="mono">release</code> branch with verified SHA-256 checksums.</p>
          </div>
          <div style="display:flex;gap:16px;font-size:13.5px;">
            <a href="${escapeHtml(baseUrl)}/SHA256SUMS.txt" class="mono">SHA256SUMS.txt</a>
            <a href="${escapeHtml(baseUrl)}/package-manifests.zip" class="mono">Homebrew / AUR / Winget</a>
            <a href="${escapeHtml(releaseUrl)}">All Release Assets &rarr;</a>
          </div>
        </div>

        <div class="dl-groups" id="dl-groups">
          ${downloadsHtml}
        </div>
      </div>
    </section>

    <section class="block" id="release-notes">
      <div class="container">
        <div class="section-head">
          <div>
            <h2>What’s New in ${escapeHtml(tag)}</h2>
            <p>Extracted automatically from <code class="mono">CHANGELOG.md</code> upon release.</p>
          </div>
          <a href="./changelog.html" style="font-size:14px;">Read Full Changelog &rarr;</a>
        </div>
        <div class="prose" style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:28px;">
          ${markdownToBasicHtml(notes)}
        </div>
      </div>
    </section>
  </main>

  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot preview">
    <div class="lightbox-inner">
      <div class="lightbox-bar">
        <span id="lightbox-title">Screenshot</span>
        <button type="button" id="lightbox-close" class="btn-secondary" style="padding:4px 12px;font-size:12px;">Close (Esc)</button>
      </div>
      <img id="lightbox-img" src="" alt="" />
    </div>
  </div>

  ${renderFooter()}

  <script>
    (function () {
      // Promote and highlight the visitor's detected OS family group
      var ua = (navigator.platform + ' ' + navigator.userAgent).toLowerCase();
      var os = ua.includes('mac') ? 'macos' : ua.includes('win') ? 'windows' : (ua.includes('linux') || ua.includes('x11')) ? 'linux' : '';
      if (os) {
        var groupsContainer = document.getElementById('dl-groups');
        var matchedGroup = document.querySelector('.dl-group[data-os-group="' + os + '"]');
        if (groupsContainer && matchedGroup) {
          matchedGroup.classList.add('is-detected');
          groupsContainer.insertBefore(matchedGroup, groupsContainer.firstChild);
        }
        document.querySelectorAll('.dl-card[data-os="' + os + '"]').forEach(function (el) {
          el.classList.add('recommended');
        });
      }

      // Copy install command buttons
      document.querySelectorAll('.dl-copy[data-copy]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var text = btn.getAttribute('data-copy') || '';
          if (!text || !navigator.clipboard) return;
          navigator.clipboard.writeText(text).then(function () {
            btn.textContent = 'Copied';
            setTimeout(function () { btn.textContent = 'Copy'; }, 1400);
          });
        });
      });

      // On-demand inline web demo loader
      function mountDemo() {
        var stage = document.getElementById('demo-stage');
        if (!stage || stage.querySelector('iframe')) return;
        stage.innerHTML = '<iframe src="./demo/" title="Gitdrasil Interactive Web Demo" allow="clipboard-read; clipboard-write"></iframe>';
      }
      var b1 = document.getElementById('load-inline-demo');
      var b2 = document.getElementById('load-inline-demo-cta');
      if (b1) b1.addEventListener('click', mountDemo);
      if (b2) b2.addEventListener('click', mountDemo);

      // Screenshot lightbox
      var lb = document.getElementById('lightbox');
      var lbImg = document.getElementById('lightbox-img');
      var lbTitle = document.getElementById('lightbox-title');
      var lbClose = document.getElementById('lightbox-close');
      function closeLb() { if (lb) lb.classList.remove('open'); }
      document.querySelectorAll('img[data-lightbox-title]').forEach(function (img) {
        img.addEventListener('click', function () {
          if (!lb || !lbImg || !lbTitle) return;
          lbImg.src = img.src;
          lbImg.alt = img.alt;
          lbTitle.textContent = img.getAttribute('data-lightbox-title') || img.alt;
          lb.classList.add('open');
        });
      });
      if (lbClose) lbClose.addEventListener('click', closeLb);
      if (lb) lb.addEventListener('click', function (e) { if (e.target === lb) closeLb(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeLb(); });
    })();
  </script>
</body>
</html>
`;

  // 2. Auto-Updated Documentation Page (docs.html)
  const docsHtml = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Documentation — Gitdrasil ${escapeHtml(tag)}</title>
  <meta name="description" content="Installation guides, Git provider setup, workflows, VS Code extension, and release-branch automation docs for Gitdrasil ${escapeHtml(tag)}." />
${headIconsHtml}
  <style>${sharedCss}</style>
</head>
<body>
  ${renderTopbar('docs')}

  <div class="container docs-layout">
    <aside class="docs-toc" aria-label="Documentation sections">
      <div class="mono" style="font-size:12px;color:var(--accent);margin-bottom:10px;">Docs · ${escapeHtml(tag)}</div>
      <a href="#quickstart">01. Quick Start &amp; Web Demo</a>
      <a href="#installation">02. Desktop Installation</a>
      <a href="#vscode">03. VS Code Extension</a>
      <a href="#workflows">04. Core Workflows</a>
      <a href="#providers">05. Git Providers &amp; SSH</a>
      <a href="#release-pipeline">06. Release Automation</a>
    </aside>

    <article class="prose">
      <h1>Gitdrasil Documentation</h1>
      <p>
        Complete user and maintainer guide for <strong>Gitdrasil ${escapeHtml(tag)}</strong> —
        licensed under <strong>MPL-2.0</strong> and <strong>100% free for private, commercial, and self-hosted repositories</strong>.
        This documentation, the live <a href="./demo/">client-side web demo</a>, and the <a href="./changelog.html">changelog</a>
        are rebuilt and published automatically whenever a new version lands on the <code>release</code> branch.
      </p>

      <h2 id="quickstart">01. Quick Start &amp; Web Demo</h2>
      <p>
        You can launch Gitdrasil immediately in your browser via the <a href="./demo/">Live Web Demo</a> with zero installation,
        or run it locally from source:
      </p>
      <pre><code>git clone ${escapeHtml(repoUrl)}.git
cd gitdrasil
npm install
npm run dev          # Opens workbench at http://localhost:3000</code></pre>

      <h2 id="installation">02. Desktop Installation (${escapeHtml(tag)})</h2>
      <p>Direct native installers built with Tauri v2 and Rust are published to <a href="${escapeHtml(releaseUrl)}">GitHub Releases</a>:</p>
      <table>
        <thead>
          <tr><th>Platform</th><th>Package</th><th>Install Command</th></tr>
        </thead>
        <tbody>
          <tr><td>macOS Universal</td><td><code>Gitdrasil-macos-universal.dmg</code></td><td>Open <code>.dmg</code> and drag to Applications (or use Homebrew Cask <code>gitdrasil.rb</code>)</td></tr>
          <tr><td>Windows x64</td><td><code>Gitdrasil-windows-x64-setup.exe</code> / <code>.msi</code></td><td>Run installer or <code>msiexec /i Gitdrasil-windows-x64.msi</code></td></tr>
          <tr><td>Debian / Ubuntu / Mint</td><td><code>Gitdrasil-linux-x64.deb</code></td><td><code>sudo apt install ./Gitdrasil-linux-x64.deb</code></td></tr>
          <tr><td>Fedora / RHEL / openSUSE</td><td><code>Gitdrasil-linux-x64.rpm</code></td><td><code>sudo dnf install ./Gitdrasil-linux-x64.rpm</code></td></tr>
          <tr><td>Universal Linux</td><td><code>Gitdrasil-linux-x64.AppImage</code></td><td><code>chmod +x Gitdrasil-linux-x64.AppImage &amp;&amp; ./Gitdrasil-linux-x64.AppImage</code></td></tr>
          <tr><td>Linux Flatpak (Sandboxed)</td><td><code>Gitdrasil-linux-x64.flatpak</code></td><td><code>flatpak install --user ./Gitdrasil-linux-x64.flatpak &amp;&amp; flatpak run dev.gitdrasil.app</code></td></tr>
        </tbody>
      </table>
      <p>Verify every downloaded installer using <code>SHA256SUMS.txt</code>:</p>
      <pre><code>curl -LO ${escapeHtml(baseUrl)}/SHA256SUMS.txt
sha256sum -c --ignore-missing SHA256SUMS.txt</code></pre>

      <h2 id="vscode">03. VS Code Sidebar Extension</h2>
      <p>
        Install the dedicated Gitdrasil activity-bar icon and summarized single-file history viewer directly from the
        <code>.vsix</code> release asset or Marketplace / Open VSX:
      </p>
      <pre><code>code --install-extension gitdrasil-vscode.vsix</code></pre>

      <h2 id="workflows">04. Core Workflows</h2>
      <ul>
        <li><strong>Multi-Lane Commit Graph</strong>: Inspect branch topology, merge commits, tags, and ahead/behind counts.</li>
        <li><strong>Right-Click Sidebar Menus</strong>: Right-click any local branch, remote branch, tag, stash, or PR to pull, push, set upstream, reset (Soft / Mixed / Hard), rename, cherry-pick, revert, copy SHA/links, or delete safely.</li>
        <li><strong>Repository Snapshot Explorer</strong>: Switch to any branch, tag, commit, or working tree from the top toolbar or any ref context menu to browse files at that point in time, view stage diffs, and open single-file change history.</li>
        <li><strong>3-Way Merge Conflict Editor</strong>: Resolve conflicts hunk-by-hunk with live output preview.</li>
        <li><strong>Theme Studio</strong>: Choose dark or light templates, customize palette variables and commit-lane colors, and export or import JSON theme presets.</li>
      </ul>

      <h2 id="providers">05. Git Providers &amp; SSH</h2>
      <p>
        Connect GitHub, GitLab, Bitbucket, Gitea, Forgejo, Azure DevOps, or any self-hosted Git instance using OAuth2,
        Personal Access Tokens, and generated Ed25519/RSA SSH keys with one-click public key upload.
      </p>

      <h2 id="release-pipeline">06. Release-Branch Automation</h2>
      <p>
        Releases are governed by the root <code>VERSION</code> file and <code>CHANGELOG.md</code>, triggered on pushes to the
        <code>release</code> branch:
      </p>
      <pre><code># 1. Update VERSION and CHANGELOG.md
npm run version:sync
git add VERSION CHANGELOG.md package.json src-tauri/ vscode-extension/ flatpak/
git commit -m "chore(release): prepare v${escapeHtml(version)}"

# 2. Push to the release branch
git checkout -B release
git push origin release</code></pre>
      <p>
        The workflow inspects existing Git tags and GitHub Release assets first. If everything for <code>v${escapeHtml(version)}</code>
        is already published, it stops cleanly without wasting CI minutes; otherwise it builds only the missing platform packages,
        generates Homebrew/AUR/Winget manifests, publishes to VS Code Marketplace &amp; Open VSX (when <code>VSCE_PAT</code> /
        <code>OVSX_PAT</code> secrets are configured), and redeploys this GitHub Pages site, docs, changelog, and web demo.
      </p>
    </article>
  </div>

  ${renderFooter()}
</body>
</html>
`;

  // 3. Full Changelog Page (changelog.html)
  const changelogHtml = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Changelog — Gitdrasil ${escapeHtml(tag)}</title>
${headIconsHtml}
  <style>${sharedCss}</style>
</head>
<body>
  ${renderTopbar('changelog')}

  <main class="container" style="padding:48px 24px 72px;">
    <div class="meta-line">
      <span class="mono">Latest: ${escapeHtml(tag)}</span>
      <span aria-hidden="true">·</span>
      <a href="${escapeHtml(releaseUrl)}">View on GitHub Releases</a>
    </div>
    <article class="prose" style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:32px;">
      ${markdownToBasicHtml(fullChangelog)}
    </article>
  </main>

  ${renderFooter()}
</body>
</html>
`;

  fs.writeFileSync(path.join(outDir, 'index.html'), indexHtml, 'utf8');
  fs.writeFileSync(path.join(outDir, 'docs.html'), docsHtml, 'utf8');
  fs.writeFileSync(path.join(outDir, 'changelog.html'), changelogHtml, 'utf8');
  console.log(
    `Generated GitHub Pages site in ${outDir}/ (index.html, docs.html, changelog.html, releases.json, screenshots/${hasWebDemo ? ', demo/' : ''}).`
  );
}

const [, , cmd, ...args] = process.argv;

switch (cmd) {
  case 'sync':
    runSyncOrVerify('sync');
    break;
  case 'verify':
    runSyncOrVerify('verify');
    break;
  case 'extract-notes': {
    const version = args[0] || readVersion();
    const outFile = args[1];
    const notes = extractChangelogNotes(version);
    if (outFile) {
      fs.writeFileSync(outFile, notes + '\n', 'utf8');
      console.log(`Extracted changelog notes for v${version} -> ${outFile}`);
    } else {
      process.stdout.write(notes + '\n');
    }
    break;
  }
  case 'generate-manifests': {
    const [version, repoSlug, checksumsPath, outDir] = args;
    if (!version || !repoSlug || !outDir) {
      console.error('Usage: release-tools.mjs generate-manifests <version> <owner/repo> <checksumsFile> <outDir>');
      process.exit(1);
    }
    generatePackageManifests(version, repoSlug, checksumsPath, outDir);
    break;
  }
  case 'generate-pages': {
    const positional = [];
    let demoDir = '';
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] === '--demo-dir' && args[i + 1]) {
        demoDir = args[i + 1];
        i += 1;
      } else {
        positional.push(args[i]);
      }
    }
    const [versionArg, repoSlug, checksumsPath, notesPath, outDir] = positional;
    const version = versionArg || readVersion();
    if (!repoSlug || !outDir) {
      console.error('Usage: release-tools.mjs generate-pages <version> <owner/repo> <checksumsFile> <notesFile> <outDir> [--demo-dir dist]');
      process.exit(1);
    }
    generateGitHubPages(version, repoSlug, checksumsPath, notesPath, outDir, demoDir);
    break;
  }
  default:
    console.error('Unknown command. Expected: sync | verify | extract-notes | generate-manifests | generate-pages');
    process.exit(1);
}
