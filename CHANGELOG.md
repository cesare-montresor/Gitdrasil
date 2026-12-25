# Changelog

All notable changes to **Gitdrasil** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Future enhancements and upcoming release items go here.

## [0.3.2] - 2026-12-25

### Added
- **Direct Personal Access Token Integrations**: Connect GitHub, GitLab, Bitbucket, and self-hosted Git servers (Gitea, Forgejo/Codeberg, GitLab Self-Managed, GitHub Enterprise) directly from standalone desktop apps and web builds using Personal Access Tokens—supporting private repository browsing, authenticated disk clones, and SSH key sync without requiring an OAuth server.
- **Playwright Browser E2E & Expanded UI Test Suites**: Added real Chromium Playwright UI tests (`npm run test:e2e`) running against the built production bundle plus expanded Vitest UI suites covering Settings, offline GitHub PAT sign-in, Diff Viewer inline editing, File History, 3-Way Merge Conflict resolution, Command Palette shortcuts, themes, and Commit Graph context menus—all automated in CI.
- **Website Icons & Community Links**: Added OS family, Git provider, and UI icons across the GitHub Pages site, docs, and changelog alongside direct Contribute and Feedback & Issues links.

### Changed
- **Unified Single `main` Release Workflow**: Consolidated GitHub Actions into a single `main.yml` pipeline that detects `VERSION` bumps on `main` to orchestrate validation, browser UI tests, cross-platform installers, VS Code extension packaging, and GitHub Pages deployment.
- **Polished README & Integrations UI**: Added the Gitdrasil emblem and refreshed documentation in `README.md`, and moved optional self-hosted OAuth App configuration behind a clean collapsible section.

### Fixed
- **Desktop Settings Reliability (Linux `.rpm` / `.flatpak`)**: Bundled `SettingsView` directly with an error boundary, switched Tauri builds to relative `./` Vite asset paths with a WebKitGTK-compatible CSP, and enabled the Linux `WEBKIT_DISABLE_DMABUF_RENDERER=1` fallback automatically.
- **GNOME Software Icons & AppStream Metadata**: Added `64x64` PNG and scalable SVG icons, AppStream metainfo with real Gitdrasil project links for `.rpm`/`.deb`, and in-SDK `appstreamcli compose` + Flathub runtime metadata for `.flatpak` bundles.

## [0.3.1] - 2026-12-24

### Added
- **Clean Start Screen & Zero Bundled Demo Repos**: Replaced pre-seeded demo repositories with a clean `WelcomeView` start screen for opening local disk repositories, cloning, or initializing new workspaces.
- **Automated UI E2E & Core Performance Test Suite**: Added 15 automated Vitest + Testing Library tests covering full Git workflows, Myers diffing, undo/redo structural sharing, and native delta hydration.
- **OS-Grouped Website Downloads & Private Repo Highlight**: Regrouped GitHub Pages downloads by OS family (Windows, Linux, macOS, Editor Extensions) with automatic detected-OS promotion, one-click command copy, and explicit MPL-2.0 free-for-private-repos messaging.

### Changed
- **MPL-2.0 License**: Migrated project licensing to Mozilla Public License 2.0 across all packages, desktop bundles, Flatpak metadata, and VS Code extension manifests.
- **Exact Vector Gitdrasil Brand Icons**: Applied the custom vector Gitdrasil icon set across the web app, adaptive favicon, Tauri desktop icons (`.png`, `.ico`, `.icns`), VS Code sidebar extension, and GitHub Pages header.
- **Major Performance, Memory & Bundle Optimizations**:
  - Replaced `O(N*M)` quadratic diff DP matrix with **Myers `O(ND)` diff** and removed duplicate diff computation in single-file history.
  - Switched undo/redo snapshots to **structural sharing** (eliminating full deep clones of immutable commit trees) and excluded ephemeral undo stacks from `localStorage` persistence.
  - Virtualized large commit graphs, memoized core workspace panels, upgraded graph topological sorting to a binary max-heap, and code-split heavy secondary views (~232 KB trimmed from initial JS bundle).
  - Moved blocking Tauri/Rust `libgit2` & CLI commands onto `tokio::task::spawn_blocking` and switched native snapshots to delta-only index/working overrides (~66% smaller IPC payloads).

### Fixed
- Resolved Rust borrow-checker (`E0502`) issue in `src-tauri/src/git_native.rs`, added `cargo check` to CI, hardened GitHub Pages relative asset paths (`VITE_BASE_PATH='./'`), and fixed download button text overflow on the website.

## [0.3.0] - 2026-12-23

### Added
- **Native Desktop Git Backend**: Full local disk repository support in the Tauri desktop app via `libgit2` + system `git` CLI — browse and open local `.git` folders, clone remote URLs to disk, `git init` local directories, run real Git commands from the toolbar and terminal, and auto-reload on window focus.
- **Multi-Repo Tab Bar with Dirty Indicators**: Rich repository tabs with Local Disk vs. Sandbox icons, live uncommitted file counts, merge conflict alerts, ahead/behind counts, right-click tab context menu, middle-click close, `Alt+1..9` tab switching, and remembered tabs across sessions.
- **Interactive Rebase & Commit Context Actions**: Nested Soft/Mixed/Hard reset submenu, visual Interactive Rebase modal (`Pick`, `Reword`, `Squash`, `Fixup`, `Drop`, reorder), edit/drop/move commit, `.patch` export, and copy remote commit link.
- **Inspector & Searchable Settings Upgrades**: `Path | Tree` file view toggle and `View all files` mode in commit inspection, proactive conflict prevention notices, searchable Preferences rail, and Global vs. Repo-Specific settings (`Encoding, Gitflow & LFS`).
- **Windows ARM64 & Shared CI Workflows**: Added native `windows-arm64` NSIS & portable ZIP builds alongside `windows-x64`, reusable GitHub Actions composite setup + desktop build workflow, and direct clickable installer links in GitHub Release notes.

## [0.2.0] - 2026-12-23

### Added
- **Cross-Platform Desktop Installers**: Native Tauri v2 + Rust packages for macOS Universal (`.dmg`, `.zip`), Windows x64 (`.exe` NSIS, `.msi` WiX, `.zip`), and Linux x64 & ARM64 (`.deb`, `.rpm`, `.AppImage`, `.flatpak`).
- **VS Code Sidebar Extension**: Dedicated Gitdrasil activity bar icon, branch/commit overview, and summarized single-file Git history webview (`.vsix`).
- **Repository Snapshot Explorer**: Preview the complete folder and file tree at any branch, tag, commit, or working tree and jump directly into any file's change history.
- **Left-Column Context Menus**: Right-click actions for local branches, remote branches, tags, stashes, and pull requests, including nested Reset modes, rename, cherry-pick, revert, and patch application.
- **Customizable Theme Studio**: Dark and light theme templates with live color palette customization, preset import/export, and synchronized commit-graph lane colors.
- **Universal Git Provider Integration**: OAuth2 + SSH key management for GitHub, GitLab, Bitbucket, Gitea, Forgejo, Azure DevOps, and self-hosted Git servers.
- **Automated Release-Branch Pipeline**: Push-to-`release` version verification against Git tags and GitHub Releases, incremental builds for missing assets only, package manifests (Homebrew, AUR, Winget), VS Code Marketplace / Open VSX publishing, and GitHub Pages release portal.

## [0.1.0] - 2026-12-01

### Added
- Initial visual Git client with multi-lane commit graph, 3-way merge conflict editor, diff viewer, staging panel, and interactive stash management.
