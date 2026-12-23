# Gitdrasil — Open-Source Cross-Platform Visual Git Client

Gitdrasil is an open-source visual Git client built with **React + TypeScript + Tailwind CSS** and wrapped in **Tauri v2 + Rust** (`libgit2` + OS Keychain) for native macOS, Windows, and Linux desktop distributions.

## Building Cross-Platform Release ZIPs (GitHub Actions)

This repository includes `.github/workflows/release.yml`, which compiles native desktop binaries on macOS (Apple Silicon + Intel Universal), Windows (x64), and Linux (x64) and automatically publishes downloadable ZIPs to GitHub Releases:

- `Gitdrasil-macos-universal.zip` (`Gitdrasil.app` + `.dmg`)
- `Gitdrasil-windows-x64.zip` (`Gitdrasil.exe` + `.msi` + NSIS installer)
- `Gitdrasil-linux-x64.zip` (`.AppImage` + `.deb`)
- `gitdrasil-vscode.vsix` (VS Code left-sidebar extension)
- `Gitdrasil-all-clients.zip` (all desktop clients + VS Code extension combined)

### Cut the First Release (`v0.2.0`)

1. Push this repository to GitHub.
2. Either trigger **Actions → Release Gitdrasil Desktop → Run workflow** in GitHub, or push a version tag:

```bash
git tag v0.2.0
git push origin v0.2.0
```

Once the workflow completes (~6–10 minutes), download the ZIPs and `.vsix` directly from the **Releases** tab (or workflow artifacts).

## VS Code Extension (`vscode-extension/`)

Gitdrasil includes a dedicated VS Code extension that adds a **Gitdrasil** icon to the left Activity Bar with:
- **Active File History** (auto-tracks your active editor file with a summary of commits, `+add / -del` churn, primary author, and instant native side-by-side diffs)
- **Branches & Commits** (local branch checkout, remotes grouped by origin, and an interactive Commit Graph tab)
- **Right-Click Context Menus** in both Explorer and Editor (`Gitdrasil: View Summarized File History`)

```bash
cd vscode-extension
npm install
npm run package
code --install-extension gitdrasil-vscode-0.2.0.vsix
```

## Local Desktop Development

Requires **Node.js 22+** and **Rust 1.77+** (plus WebKitGTK dev headers on Linux):

```bash
npm install
npm run tauri:dev      # Launch native desktop window
npm run tauri:build    # Build native installer for your current OS
```
