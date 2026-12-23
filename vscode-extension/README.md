# Gitdrasil for VS Code

Visual Git companion right inside the VS Code left Activity Bar:

- **Left Sidebar Icon**: Click the **Gitdrasil** World-Tree icon in the Activity Bar to open the sidebar.
- **Active File History (Summarized)**: Automatically follows your currently open file (`git log --follow --numstat`), showing total revisions, cumulative `+add / -del` churn, primary author & contributor breakdown, and a clickable timeline.
- **Instant Side-by-Side Diffs & Restore**: Click any commit in the sidebar or full report to open VS Code's native side-by-side diff (`vs Parent` or `vs Working Tree`), or restore the file to an earlier revision.
- **Branches & Grouped Remotes**: Browse local branches (one-click checkout), remote branches grouped by origin (`origin`, `upstream`, etc.), and open the interactive **Commit Graph** tab.
- **Right-Click Context Menus**: Right-click any file in the Explorer or Editor and choose **Gitdrasil: View Summarized File History**.

## Build & Install Locally

```bash
cd vscode-extension
npm install
npm run package
code --install-extension gitdrasil-vscode-0.2.0.vsix
```
