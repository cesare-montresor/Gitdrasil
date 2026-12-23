# Changelog

All notable changes to **Gitdrasil** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Future enhancements and upcoming release items go here.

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
