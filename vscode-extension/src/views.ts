import * as vscode from 'vscode';
import * as path from 'node:path';
import {
  BranchInfo,
  FileCommitEntry,
  RepoOverviewData,
  SingleFileHistorySummary,
  findRepoRoot,
  getFileContentAtCommit,
  getRepoOverview,
  getSingleFileHistory,
} from './gitRunner';

export const GIT_SCHEME = 'gitdrasil-git';

export function buildGitUri(repoRoot: string, sha: string, relativePath: string): vscode.Uri {
  const fileName = path.basename(relativePath);
  const query = new URLSearchParams({
    root: repoRoot,
    sha,
    path: relativePath,
  }).toString();
  return vscode.Uri.parse(`${GIT_SCHEME}:/${encodeURIComponent(fileName)}?${query}`);
}

export class GitContentProvider implements vscode.TextDocumentContentProvider {
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const params = new URLSearchParams(uri.query);
    const repoRoot = params.get('root') || '';
    const sha = params.get('sha') || '';
    const relPath = params.get('path') || '';
    if (!repoRoot || !sha || !relPath) return '';
    return getFileContentAtCommit(repoRoot, sha, relPath);
  }
}

export function formatRelativeTime(unixSeconds: number | null): string {
  if (!unixSeconds) return '—';
  const delta = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (delta < 60) return 'just now';
  if (delta < 3600) return `${Math.floor(delta / 60)}m ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)}h ago`;
  if (delta < 86400 * 30) return `${Math.floor(delta / 86400)}d ago`;
  const d = new Date(unixSeconds * 1000);
  return d.toISOString().slice(0, 10);
}

export class HistoryTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly kind: 'info' | 'summaryGroup' | 'summaryMetric' | 'commit',
    public readonly summary?: SingleFileHistorySummary,
    public readonly entry?: FileCommitEntry
  ) {
    super(label, collapsibleState);
  }
}

export class ActiveFileHistoryProvider implements vscode.TreeDataProvider<HistoryTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<HistoryTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private activeFileUri: vscode.Uri | undefined;
  private cachedSummary: SingleFileHistorySummary | null = null;

  constructor() {
    this.activeFileUri = this.resolveActiveFileUri();
  }

  private resolveActiveFileUri(): vscode.Uri | undefined {
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
      return editor.document.uri;
    }
    return this.activeFileUri;
  }

  getActiveFileUri(): vscode.Uri | undefined {
    return this.resolveActiveFileUri();
  }

  getCachedSummary(): SingleFileHistorySummary | null {
    return this.cachedSummary;
  }

  setTargetFile(uri: vscode.Uri | undefined): void {
    if (uri && uri.scheme === 'file') {
      this.activeFileUri = uri;
    }
    this.cachedSummary = null;
    this._onDidChangeTreeData.fire();
  }

  refresh(): void {
    this.activeFileUri = this.resolveActiveFileUri();
    this.cachedSummary = null;
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: HistoryTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: HistoryTreeItem): Promise<HistoryTreeItem[]> {
    const target = this.resolveActiveFileUri();
    if (!target) {
      const empty = new HistoryTreeItem(
        'Open a file to view its Git history',
        vscode.TreeItemCollapsibleState.None,
        'info'
      );
      empty.iconPath = new vscode.ThemeIcon('file');
      return [empty];
    }

    if (!element) {
      const repoRoot = await findRepoRoot(path.dirname(target.fsPath));
      if (!repoRoot) {
        const noGit = new HistoryTreeItem(
          'Current file is outside a Git repository',
          vscode.TreeItemCollapsibleState.None,
          'info'
        );
        noGit.iconPath = new vscode.ThemeIcon('warning');
        return [noGit];
      }

      const summary = await getSingleFileHistory(repoRoot, target.fsPath, 60);
      this.cachedSummary = summary;

      if (summary.totalCommits === 0) {
        const untracked = new HistoryTreeItem(
          `${path.basename(target.fsPath)} — no commits yet`,
          vscode.TreeItemCollapsibleState.None,
          'info'
        );
        untracked.description = 'Untracked or uncommitted';
        untracked.iconPath = new vscode.ThemeIcon('new-file');
        return [untracked];
      }

      const items: HistoryTreeItem[] = [];

      // 1. Executive Summary Card Node (expanded by default)
      const summaryNode = new HistoryTreeItem(
        `Summary · ${path.basename(summary.relativePath)}`,
        vscode.TreeItemCollapsibleState.Expanded,
        'summaryGroup',
        summary
      );
      summaryNode.description = `${summary.totalCommits} commits · +${summary.totalAdditions} / -${summary.totalDeletions}`;
      summaryNode.iconPath = new vscode.ThemeIcon('sparkle');
      summaryNode.tooltip = `Click the History Summary icon in the title bar to open the full interactive report for ${summary.relativePath}`;
      items.push(summaryNode);

      // 2. Commit Revision Timeline
      for (const entry of summary.entries) {
        const item = new HistoryTreeItem(
          entry.subject || '(no commit message)',
          vscode.TreeItemCollapsibleState.None,
          'commit',
          summary,
          entry
        );
        item.contextValue = 'fileHistoryCommit';
        item.description = `${entry.shortSha} · +${entry.additions}/-${entry.deletions} · ${entry.author} · ${formatRelativeTime(entry.timestamp)}`;
        item.tooltip = new vscode.MarkdownString(
          `**${entry.subject}**\n\n` +
            `- Commit: \`${entry.shortSha}\`\n` +
            `- Author: ${entry.author}\n` +
            `- Date: ${new Date(entry.timestamp * 1000).toLocaleString()}\n` +
            `- Churn: \`+${entry.additions} / -${entry.deletions}\`\n` +
            `- Click to open side-by-side diff`
        );
        item.iconPath = new vscode.ThemeIcon(
          entry.status === 'A'
            ? 'diff-added'
            : entry.status === 'R'
              ? 'diff-renamed'
              : 'git-commit'
        );
        item.command = {
          command: 'gitdrasil.diffCommit',
          title: 'Compare Commit with Parent',
          arguments: [item],
        };
        items.push(item);
      }

      return items;
    }

    if (element.kind === 'summaryGroup' && element.summary) {
      const s = element.summary;
      const topContrib = s.contributors[0];

      const churnNode = new HistoryTreeItem(
        `Total Churn: +${s.totalAdditions} / -${s.totalDeletions} lines`,
        vscode.TreeItemCollapsibleState.None,
        'summaryMetric',
        s
      );
      churnNode.description = `${s.totalCommits} revisions`;
      churnNode.iconPath = new vscode.ThemeIcon('pulse');

      const ownerNode = new HistoryTreeItem(
        `Primary Author: ${topContrib ? topContrib.author : '—'}`,
        vscode.TreeItemCollapsibleState.None,
        'summaryMetric',
        s
      );
      ownerNode.description = topContrib
        ? `${topContrib.sharePct}% (${s.contributors.length} contributor${s.contributors.length === 1 ? '' : 's'})`
        : '';
      ownerNode.iconPath = new vscode.ThemeIcon('person');

      const spanNode = new HistoryTreeItem(
        `Timeline: ${formatRelativeTime(s.lastCommitAt)}`,
        vscode.TreeItemCollapsibleState.None,
        'summaryMetric',
        s
      );
      spanNode.description = s.firstCommitAt
        ? `created ${new Date(s.firstCommitAt * 1000).toISOString().slice(0, 10)}`
        : '';
      spanNode.iconPath = new vscode.ThemeIcon('calendar');

      const openFullNode = new HistoryTreeItem(
        'Open Full Visual History Report',
        vscode.TreeItemCollapsibleState.None,
        'summaryMetric',
        s
      );
      openFullNode.iconPath = new vscode.ThemeIcon('open-preview');
      openFullNode.command = {
        command: 'gitdrasil.openFileHistorySummary',
        title: 'Open Summarized File History',
        arguments: [target],
      };

      return [churnNode, ownerNode, spanNode, openFullNode];
    }

    return [];
  }
}

export class RepoTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly kind: 'section' | 'remoteOrigin' | 'branch' | 'commit' | 'info',
    public readonly payload?: {
      repoRoot?: string;
      branch?: BranchInfo;
      originName?: string;
      branches?: BranchInfo[];
    }
  ) {
    super(label, collapsibleState);
  }
}

export class RepoOverviewProvider implements vscode.TreeDataProvider<RepoTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<RepoTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private overview: RepoOverviewData | null = null;

  refresh(): void {
    this.overview = null;
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: RepoTreeItem): vscode.TreeItem {
    return element;
  }

  private async resolveWorkspaceRepoRoot(): Promise<string | null> {
    const activeDoc = vscode.window.activeTextEditor?.document;
    if (activeDoc && activeDoc.uri.scheme === 'file') {
      const root = await findRepoRoot(path.dirname(activeDoc.uri.fsPath));
      if (root) return root;
    }
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) {
      return findRepoRoot(folder.uri.fsPath);
    }
    return null;
  }

  async getChildren(element?: RepoTreeItem): Promise<RepoTreeItem[]> {
    if (!element) {
      const repoRoot = await this.resolveWorkspaceRepoRoot();
      if (!repoRoot) {
        const empty = new RepoTreeItem(
          'No Git repository open',
          vscode.TreeItemCollapsibleState.None,
          'info'
        );
        empty.iconPath = new vscode.ThemeIcon('repo');
        return [empty];
      }

      this.overview = await getRepoOverview(repoRoot, 35);
      const remoteOriginCount = Object.keys(this.overview.remotesByOrigin).length;

      const localSection = new RepoTreeItem(
        'Local Branches',
        vscode.TreeItemCollapsibleState.Expanded,
        'section',
        { repoRoot }
      );
      localSection.description = `${this.overview.localBranches.length}`;
      localSection.iconPath = new vscode.ThemeIcon('git-branch');

      const remoteSection = new RepoTreeItem(
        'Remotes (Grouped by Origin)',
        vscode.TreeItemCollapsibleState.Expanded,
        'section',
        { repoRoot }
      );
      remoteSection.description = `${remoteOriginCount} remote${remoteOriginCount === 1 ? '' : 's'}`;
      remoteSection.iconPath = new vscode.ThemeIcon('cloud');

      const commitsSection = new RepoTreeItem(
        'Recent Commits',
        vscode.TreeItemCollapsibleState.Collapsed,
        'section',
        { repoRoot }
      );
      commitsSection.description = `${this.overview.recentCommits.length}`;
      commitsSection.iconPath = new vscode.ThemeIcon('git-commit');

      return [localSection, remoteSection, commitsSection];
    }

    if (!this.overview) return [];

    if (element.kind === 'section') {
      if (element.label === 'Local Branches') {
        return this.overview.localBranches.map((b) => {
          const item = new RepoTreeItem(
            b.shortName,
            vscode.TreeItemCollapsibleState.None,
            'branch',
            { repoRoot: this.overview!.repoRoot, branch: b }
          );
          item.contextValue = b.isCurrent ? 'currentBranch' : 'localBranch';
          item.description = b.isCurrent ? `HEAD · ${b.sha}` : b.sha;
          item.tooltip = `${b.name} (${b.sha}) — ${b.subject}`;
          item.iconPath = new vscode.ThemeIcon(b.isCurrent ? 'check' : 'git-branch');
          return item;
        });
      }

      if (element.label === 'Remotes (Grouped by Origin)') {
        const origins = Object.keys(this.overview.remotesByOrigin).sort((a, b) =>
          a === 'origin' ? -1 : b === 'origin' ? 1 : a.localeCompare(b)
        );
        if (origins.length === 0) {
          const none = new RepoTreeItem(
            'No remotes configured',
            vscode.TreeItemCollapsibleState.None,
            'info'
          );
          return [none];
        }
        return origins.map((originName) => {
          const branches = this.overview!.remotesByOrigin[originName];
          const group = new RepoTreeItem(
            originName,
            vscode.TreeItemCollapsibleState.Expanded,
            'remoteOrigin',
            { repoRoot: this.overview!.repoRoot, originName, branches }
          );
          group.description = `${branches.length} branch${branches.length === 1 ? '' : 'es'}`;
          group.iconPath = new vscode.ThemeIcon('remote');
          return group;
        });
      }

      if (element.label === 'Recent Commits') {
        return this.overview.recentCommits.slice(0, 20).map((c) => {
          const item = new RepoTreeItem(
            c.subject || '(no message)',
            vscode.TreeItemCollapsibleState.None,
            'commit',
            { repoRoot: this.overview!.repoRoot }
          );
          item.description = `${c.shortSha} · ${c.author} · ${formatRelativeTime(c.timestamp)}`;
          item.iconPath = new vscode.ThemeIcon('git-commit');
          return item;
        });
      }
    }

    if (element.kind === 'remoteOrigin' && element.payload?.branches) {
      return element.payload.branches.map((b) => {
        const item = new RepoTreeItem(
          b.shortName,
          vscode.TreeItemCollapsibleState.None,
          'branch',
          { repoRoot: this.overview!.repoRoot, branch: b }
        );
        item.contextValue = 'remoteBranch';
        item.description = b.sha;
        item.tooltip = `${b.name} (${b.sha}) — ${b.subject}`;
        item.iconPath = new vscode.ThemeIcon('cloud-download');
        return item;
      });
    }

    return [];
  }
}
