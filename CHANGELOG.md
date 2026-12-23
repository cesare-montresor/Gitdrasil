# Changelog

All notable changes to **Gitdrasil** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Future enhancements and upcoming release items go here.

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
