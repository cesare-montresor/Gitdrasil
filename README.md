<div align="center">
  <a href="https://cesare-montresor.github.io/Gitdrasil/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./public/logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./public/logo-light.svg" />
      <img alt="Gitdrasil logo" src="./public/logo-dark.svg" width="96" height="96" />
    </picture>
  </a>

  <h1>Gitdrasil</h1>

  <p>
    <strong>Open-source cross-platform visual Git client — 100% free for private, commercial, and self-hosted repositories.</strong>
  </p>

  <p>
    <a href="https://github.com/cesare-montresor/Gitdrasil/releases/latest">
      <img src="https://img.shields.io/github/v/release/cesare-montresor/Gitdrasil?style=flat-square&color=0d9488&label=release" alt="Latest Release" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/license-MPL--2.0-0ea5e9?style=flat-square" alt="License: MPL-2.0" />
    </a>
    <a href="https://github.com/cesare-montresor/Gitdrasil/actions/workflows/main.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/cesare-montresor/Gitdrasil/main.yml?branch=main&style=flat-square&label=CI%20%26%20Release" alt="CI & Release Status" />
    </a>
    <a href="https://cesare-montresor.github.io/Gitdrasil/demo/">
      <img src="https://img.shields.io/badge/web%20demo-live-14b8a6?style=flat-square" alt="Live Web Demo" />
    </a>
  </p>

  <p>
    <a href="https://cesare-montresor.github.io/Gitdrasil/">Website &amp; Docs</a>
    &nbsp;&middot;&nbsp;
    <a href="https://cesare-montresor.github.io/Gitdrasil/demo/">Live Web Demo</a>
    &nbsp;&middot;&nbsp;
    <a href="https://github.com/cesare-montresor/Gitdrasil/releases/latest">Downloads</a>
    &nbsp;&middot;&nbsp;
    <a href="./CHANGELOG.md">Changelog</a>
  </p>
</div>

<br />

<p align="center">
  <img src="./src/assets/images/screenshot_commit_graph_1798026723533.jpg" alt="Gitdrasil multi-lane commit graph workspace" width="100%" />
</p>

---

## Why Gitdrasil?

Most visual Git clients lock private repositories, commercial teams, or interactive rebase behind paid subscriptions and mandatory accounts. **Gitdrasil** is licensed under **MPL-2.0** and is **100% free for personal, private, commercial, and self-hosted repositories**—with no accounts, no paywalls, and no seat limits.

Built with **React, TypeScript, and Tailwind CSS**, powered natively on desktop by **Tauri v2 + Rust (`libgit2`, system `git`, and OS Keychain)**, and mirrored as a zero-backend **client-side web demo** plus a **VS Code sidebar extension**.

---

## Core Capabilities

| Feature | Highlights |
| :--- | :--- |
| **Multi-Lane Commit Graph** | Virtualized multi-lane DAG with persistent branch rails, drag-and-drop merge/rebase, ahead/behind indicators, tag/stash badges, and full right-click ref menus. |
| **Interactive Rebase & History Tools** | Visual interactive rebase (`Pick`, `Reword`, `Squash`, `Fixup`, `Drop`, reorder), Soft/Mixed/Hard reset submenu, cherry-pick, revert, `.patch` export, and commit link copy. |
| **Staging, Diff & 3-Way Merge Editor** | Fast Myers `O(ND)` diff engine, file & hunk staging/discarding, `Path \| Tree` file browser, proactive conflict prevention, and hunk-by-hunk 3-way conflict resolution. |
| **Snapshot Explorer & File History** | Browse repository files at any branch, tag, commit, or working tree; inspect single-file commit timelines with churn stats, symbol changes, and one-click version restore. |
| **Multi-Repo Workbench & Terminal** | Multi-tab workspace with dirty/conflict indicators, `Alt+1..9` tab switching, remembered sessions, and an integrated Git terminal. |
| **Universal Git Providers & SSH** | Connect GitHub, GitLab, Bitbucket, Gitea, Forgejo, Azure DevOps, or self-hosted servers via OAuth2, PAT, and Ed25519/RSA SSH keys stored in native OS keychains. |
| **Theme Studio** | Built-in dark/light themes, live CSS token & graph-lane palette customization, and JSON preset import/export. |

<details>
<summary><strong>More Screenshots (Merge Editor, Snapshot Explorer, Theme Studio)</strong></summary>
<br />

| 3-Way Merge Conflict Editor | Repository Snapshot Explorer |
| :---: | :---: |
| <img src="./src/assets/images/screenshot_merge_editor_1798026728542.jpg" alt="3-Way Merge Conflict Editor" /> | <img src="./src/assets/images/screenshot_snapshot_explorer_1798026724689.jpg" alt="Repository Snapshot Explorer" /> |

| Theme Studio |
| :---: |
| <img src="./src/assets/images/screenshot_theme_studio_1798026733177.jpg" alt="Theme Studio" width="70%" /> |

</details>

---

## Downloads & Installation

All official installers include verified `SHA256SUMS.txt` checksums on the [Releases page](https://github.com/cesare-montresor/Gitdrasil/releases/latest) and the [Gitdrasil Portal](https://cesare-montresor.github.io/Gitdrasil/#downloads).

### Windows
| Architecture | Package | Install |
| :--- | :--- | :--- |
| Windows 10/11 (x64) | `Gitdrasil-windows-x64-setup.exe` | Run NSIS installer |
| Windows 10/11 Enterprise (x64) | `Gitdrasil-windows-x64.msi` | `msiexec /i Gitdrasil-windows-x64.msi` |
| Windows 11 ARM (ARM64) | `Gitdrasil-windows-arm64-setup.exe` | Run ARM64 NSIS installer |

### Linux
| Distribution | Package | Install |
| :--- | :--- | :--- |
| Debian / Ubuntu / Mint | `Gitdrasil-linux-x64.deb` | `sudo apt install ./Gitdrasil-linux-x64.deb` |
| Fedora / RHEL / openSUSE | `Gitdrasil-linux-x64.rpm` | `sudo dnf install ./Gitdrasil-linux-x64.rpm` |
| Universal Linux | `Gitdrasil-linux-x64.AppImage` | `chmod +x Gitdrasil-linux-x64.AppImage && ./Gitdrasil-linux-x64.AppImage` |
| Sandboxed Flatpak | `Gitdrasil-linux-x64.flatpak` | `flatpak install --user ./Gitdrasil-linux-x64.flatpak && flatpak run dev.gitdrasil.app` |

### VS Code Extension
Adds a dedicated **Gitdrasil** activity-bar panel with active-file history tracking, branch/commit navigation, and Explorer/Editor right-click menus:

```bash
code --install-extension gitdrasil-vscode.vsix
```

### Browser Web Demo
Try the full workbench directly in your browser with zero installation at **[cesare-montresor.github.io/Gitdrasil/demo/](https://cesare-montresor.github.io/Gitdrasil/demo/)**.

---

## Project Architecture

```text
Gitdrasil/
├── src/                      # React + TypeScript + Tailwind CSS v4 workbench
│   ├── git/                  # Myers diff, graph layout, in-browser Git engine & storage
│   ├── components/           # CommitGraph, RightInspector, DiffViewer, Snapshot & History views
│   ├── lib/                  # Native Tauri bridge, provider API client, settings & themes
│   └── test/                 # Vitest + Testing Library E2E & core unit tests
├── src-tauri/                # Tauri v2 + Rust native backend (libgit2, async IPC, SSH, keychain)
├── vscode-extension/         # Standalone VS Code sidebar extension (.vsix)
├── flatpak/                  # Linux Flatpak manifest & AppStream metainfo
├── scripts/                  # Version sync, package manifests & GitHub Pages generator
└── .github/workflows/        # Single unified main.yml (CI, version-bump releases & Pages)
```

---

## Local Development

### Prerequisites
- **Node.js 22+** and **npm**
- For native desktop builds: **Rust 1.77+** (plus WebKitGTK & `libssl-dev` headers on Linux)

### Web Workbench & Tests
```bash
git clone https://github.com/cesare-montresor/Gitdrasil.git
cd Gitdrasil
npm install

npm run dev        # Start local dev server on http://localhost:3000
npm test           # Run UI E2E & core unit tests (Vitest)
npm run lint       # TypeScript strict type-check
npm run build      # Production web bundle
```

### Native Desktop App (Tauri v2)
```bash
npm run tauri:dev      # Launch native desktop window with live frontend
npm run tauri:build    # Build native installer for your current OS
```

### VS Code Extension
```bash
cd vscode-extension
npm install
npm run package
```

---

## Release Process

Everything runs through a single unified workflow (`.github/workflows/main.yml`) on `main`:

- **Pull requests** run full CI checks (manifest verification, lint, tests, web build, Rust `cargo check`, VS Code extension build).
- **Normal pushes to `main`** run CI and redeploy the GitHub Pages site, docs, and web demo.
- **Version bumps on `main`** automatically unleash the full desktop build matrix, VS Code `.vsix` build, Git tag, GitHub Release with `SHA256SUMS.txt` & package manifests (`Homebrew`, `AUR`, `Winget`), marketplace publishing, and GitHub Pages update.

```bash
# 1. Bump VERSION and document changes in CHANGELOG.md
npm run version:sync
npm run version:verify

# 2. Commit and push directly to main
git add VERSION CHANGELOG.md package.json src-tauri/ vscode-extension/ flatpak/
git commit -m "chore(release): prepare v0.3.1"
git push origin main
```

---

## License

Gitdrasil is licensed under the **[Mozilla Public License 2.0 (MPL-2.0)](./LICENSE)**.
You are free to use Gitdrasil on **personal, private, commercial, and self-hosted repositories** at no cost.
