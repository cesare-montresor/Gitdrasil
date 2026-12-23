import * as vscode from 'vscode';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import {
  FileCommitEntry,
  SingleFileHistorySummary,
  checkoutBranch,
  findRepoRoot,
  getFileContentAtCommit,
  getRepoOverview,
  getSingleFileHistory,
} from './gitRunner';
import {
  ActiveFileHistoryProvider,
  GIT_SCHEME,
  GitContentProvider,
  HistoryTreeItem,
  RepoOverviewProvider,
  RepoTreeItem,
  buildGitUri,
} from './views';
import {
  renderCommitGraphWebviewHtml,
  renderFileHistoryWebviewHtml,
} from './webviewHtml';

async function openCommitDiff(summary: SingleFileHistorySummary, entry: FileCommitEntry): Promise<void> {
  const rightUri = buildGitUri(summary.repoRoot, entry.sha, entry.filePathAtCommit);
  const leftUri = entry.parentSha
    ? buildGitUri(summary.repoRoot, entry.parentSha, entry.filePathAtCommit)
    : buildGitUri(summary.repoRoot, 'EMPTY', entry.filePathAtCommit);

  const fileName = path.basename(entry.filePathAtCommit);
  const title = entry.parentSha
    ? `${fileName} (${entry.parentSha.slice(0, 7)} ↔ ${entry.shortSha})`
    : `${fileName} (Created in ${entry.shortSha})`;

  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
}

async function openDiffWithCurrentFile(
  summary: SingleFileHistorySummary,
  entry: FileCommitEntry
): Promise<void> {
  const leftUri = buildGitUri(summary.repoRoot, entry.sha, entry.filePathAtCommit);
  const rightUri = vscode.Uri.file(path.join(summary.repoRoot, summary.relativePath));
  const title = `${path.basename(summary.relativePath)} (${entry.shortSha} ↔ Working Tree)`;
  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title);
}

async function restoreFileToRevision(
  summary: SingleFileHistorySummary,
  entry: FileCommitEntry
): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    `Restore ${summary.relativePath} to revision ${entry.shortSha} ("${entry.subject}")?`,
    { modal: true },
    'Restore File'
  );
  if (choice !== 'Restore File') return;

  const content = await getFileContentAtCommit(summary.repoRoot, entry.sha, entry.filePathAtCommit);
  const targetAbsPath = path.join(summary.repoRoot, summary.relativePath);
  await fs.writeFile(targetAbsPath, content, 'utf8');
  vscode.window.showInformationMessage(
    `Gitdrasil restored ${summary.relativePath} to ${entry.shortSha}.`
  );
}

export function activate(context: vscode.ExtensionContext): void {
  const gitContentProvider = new GitContentProvider();
  const fileHistoryProvider = new ActiveFileHistoryProvider();
  const repoOverviewProvider = new RepoOverviewProvider();

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(GIT_SCHEME, gitContentProvider),
    vscode.window.registerTreeDataProvider('gitdrasil.fileHistory', fileHistoryProvider),
    vscode.window.registerTreeDataProvider('gitdrasil.repoOverview', repoOverviewProvider)
  );

  // Automatically follow the active file in the editor
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor && editor.document.uri.scheme === 'file') {
        fileHistoryProvider.setTargetFile(editor.document.uri);
      }
    }),
    vscode.workspace.onDidSaveTextDocument(() => {
      fileHistoryProvider.refresh();
      repoOverviewProvider.refresh();
    })
  );

  // Refresh command
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.refresh', () => {
      fileHistoryProvider.refresh();
      repoOverviewProvider.refresh();
    })
  );

  // Diff commit vs parent
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.diffCommit', async (item?: HistoryTreeItem) => {
      if (item?.summary && item.entry) {
        await openCommitDiff(item.summary, item.entry);
      }
    })
  );

  // Diff commit vs current working file
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.diffWithHead', async (item?: HistoryTreeItem) => {
      if (item?.summary && item.entry) {
        await openDiffWithCurrentFile(item.summary, item.entry);
      }
    })
  );

  // Restore revision
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.restoreRevision', async (item?: HistoryTreeItem) => {
      if (item?.summary && item.entry) {
        await restoreFileToRevision(item.summary, item.entry);
        fileHistoryProvider.refresh();
      }
    })
  );

  // Checkout local branch
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.checkoutBranch', async (item?: RepoTreeItem) => {
      const repoRoot = item?.payload?.repoRoot;
      const branch = item?.payload?.branch;
      if (!repoRoot || !branch) return;
      try {
        await checkoutBranch(repoRoot, branch.shortName);
        vscode.window.showInformationMessage(`Gitdrasil switched to branch "${branch.shortName}".`);
        repoOverviewProvider.refresh();
        fileHistoryProvider.refresh();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Gitdrasil checkout failed: ${msg}`);
      }
    })
  );

  // Summarized Single File History Webview Panel
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.openFileHistorySummary', async (uri?: vscode.Uri) => {
      const targetUri = uri?.scheme === 'file' ? uri : fileHistoryProvider.getActiveFileUri();
      if (!targetUri) {
        vscode.window.showInformationMessage('Open a file first to inspect its Git history summary.');
        return;
      }

      const repoRoot = await findRepoRoot(path.dirname(targetUri.fsPath));
      if (!repoRoot) {
        vscode.window.showWarningMessage('Selected file is not inside a Git repository.');
        return;
      }

      const panel = vscode.window.createWebviewPanel(
        'gitdrasil.fileHistorySummary',
        `History: ${path.basename(targetUri.fsPath)}`,
        vscode.ViewColumn.Active,
        { enableScripts: true }
      );

      let currentSummary = await getSingleFileHistory(repoRoot, targetUri.fsPath, 100);
      panel.webview.html = renderFileHistoryWebviewHtml(currentSummary);

      panel.webview.onDidReceiveMessage(async (msg: { type: string; index?: number }) => {
        if (msg.type === 'refresh') {
          currentSummary = await getSingleFileHistory(repoRoot, targetUri.fsPath, 100);
          panel.webview.html = renderFileHistoryWebviewHtml(currentSummary);
          return;
        }
        const entry =
          typeof msg.index === 'number' ? currentSummary.entries[msg.index] : undefined;
        if (!entry) return;

        if (msg.type === 'diffParent') {
          await openCommitDiff(currentSummary, entry);
        } else if (msg.type === 'diffHead') {
          await openDiffWithCurrentFile(currentSummary, entry);
        } else if (msg.type === 'restore') {
          await restoreFileToRevision(currentSummary, entry);
          fileHistoryProvider.refresh();
        }
      });
    })
  );

  // Commit Graph Webview Panel
  context.subscriptions.push(
    vscode.commands.registerCommand('gitdrasil.openCommitGraph', async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      const activeFile = vscode.window.activeTextEditor?.document.uri;
      const probeDir =
        activeFile?.scheme === 'file' ? path.dirname(activeFile.fsPath) : folder?.uri.fsPath;
      if (!probeDir) {
        vscode.window.showInformationMessage('Open a workspace folder to view the Gitdrasil commit graph.');
        return;
      }

      const repoRoot = await findRepoRoot(probeDir);
      if (!repoRoot) {
        vscode.window.showWarningMessage('Current workspace is not a Git repository.');
        return;
      }

      const panel = vscode.window.createWebviewPanel(
        'gitdrasil.commitGraph',
        'Gitdrasil · Commit Graph',
        vscode.ViewColumn.Active,
        { enableScripts: true }
      );

      const loadGraph = async () => {
        const overview = await getRepoOverview(repoRoot, 80);
        panel.webview.html = renderCommitGraphWebviewHtml(overview);
      };

      await loadGraph();

      panel.webview.onDidReceiveMessage(async (msg: { type: string }) => {
        if (msg.type === 'refresh') {
          await loadGraph();
        }
      });
    })
  );
}

export function deactivate(): void {
  // All disposables are cleaned up via context.subscriptions
}
