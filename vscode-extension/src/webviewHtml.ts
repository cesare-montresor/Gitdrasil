import * as crypto from 'node:crypto';
import { RepoOverviewData, SingleFileHistorySummary } from './gitRunner';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(unixSeconds: number | null): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function renderFileHistoryWebviewHtml(summary: SingleFileHistorySummary): string {
  const nonce = crypto.randomBytes(16).toString('hex');

  const contributorsHtml = summary.contributors
    .slice(0, 6)
    .map(
      (c) => `
      <div class="contrib-row">
        <div class="contrib-meta">
          <span class="contrib-name">${escapeHtml(c.author)}</span>
          <span class="contrib-stats">${c.commits} commit${c.commits === 1 ? '' : 's'} · +${c.additions}/-${c.deletions} (${c.sharePct}%)</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${Math.max(4, c.sharePct)}%"></div>
        </div>
      </div>`
    )
    .join('');

  const rowsHtml = summary.entries
    .map(
      (entry, index) => `
      <tr class="commit-row">
        <td class="col-status"><span class="badge badge-${entry.status}">${entry.status}</span></td>
        <td class="col-sha"><code>${escapeHtml(entry.shortSha)}</code></td>
        <td class="col-subject">
          <div class="subject-text">${escapeHtml(entry.subject || '(no commit message)')}</div>
          <div class="meta-line">${escapeHtml(entry.author)} · ${escapeHtml(formatDate(entry.timestamp))}</div>
        </td>
        <td class="col-churn">
          <span class="add">+${entry.additions}</span>
          <span class="del">-${entry.deletions}</span>
        </td>
        <td class="col-actions">
          <button class="btn" data-action="diffParent" data-index="${index}">Diff</button>
          <button class="btn" data-action="diffHead" data-index="${index}">vs Current</button>
          <button class="btn btn-warn" data-action="restore" data-index="${index}">Restore</button>
        </td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Gitdrasil · File History</title>
  <style>
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      margin: 0;
      padding: 20px 24px;
      line-height: 1.45;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 16px;
      border-bottom: 1px solid var(--vscode-panel-border);
      padding-bottom: 12px;
      margin-bottom: 18px;
    }
    .title {
      font-size: 16px;
      font-weight: 600;
      margin: 0;
    }
    .filepath {
      font-family: var(--vscode-editor-font-family);
      font-size: 12px;
      color: var(--vscode-descriptionForeground);
      margin-top: 3px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(120px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--vscode-panel-border);
      border-radius: 6px;
      padding: 10px 12px;
    }
    .card-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-descriptionForeground);
    }
    .card-value {
      font-size: 18px;
      font-weight: 600;
      margin-top: 4px;
      font-variant-numeric: tabular-nums;
    }
    .card-sub {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      margin-top: 2px;
    }
    .section-title {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--vscode-descriptionForeground);
      margin: 18px 0 8px;
    }
    .contrib-box {
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--vscode-panel-border);
      border-radius: 6px;
      padding: 12px 14px;
      display: grid;
      gap: 8px;
    }
    .contrib-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 4px;
    }
    .contrib-stats {
      color: var(--vscode-descriptionForeground);
      font-variant-numeric: tabular-nums;
    }
    .bar-track {
      height: 5px;
      background: var(--vscode-panel-border);
      border-radius: 3px;
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      background: var(--vscode-textLink-foreground);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid var(--vscode-panel-border);
      border-radius: 6px;
      overflow: hidden;
    }
    th, td {
      text-align: left;
      padding: 9px 10px;
      border-bottom: 1px solid var(--vscode-panel-border);
      vertical-align: middle;
    }
    th {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-descriptionForeground);
      background: var(--vscode-sideBar-background);
    }
    tr:hover td {
      background: var(--vscode-list-hoverBackground);
    }
    .badge {
      display: inline-block;
      width: 18px;
      height: 18px;
      line-height: 18px;
      text-align: center;
      border-radius: 3px;
      font-size: 11px;
      font-weight: 700;
      font-family: var(--vscode-editor-font-family);
    }
    .badge-A { background: rgba(46, 160, 67, 0.22); color: #3fb950; }
    .badge-M { background: rgba(56, 139, 253, 0.22); color: #58a6ff; }
    .badge-R { background: rgba(210, 153, 34, 0.22); color: #d29922; }
    .badge-D { background: rgba(248, 81, 73, 0.22); color: #f85149; }
    .subject-text { font-weight: 500; }
    .meta-line { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 2px; }
    .col-churn { white-space: nowrap; font-family: var(--vscode-editor-font-family); font-variant-numeric: tabular-nums; }
    .add { color: #3fb950; margin-right: 6px; }
    .del { color: #f85149; }
    .col-actions { white-space: nowrap; text-align: right; }
    .btn {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid transparent;
      border-radius: 3px;
      padding: 4px 8px;
      font-size: 11px;
      cursor: pointer;
      margin-left: 4px;
    }
    .btn:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    .btn-warn:hover {
      border-color: var(--vscode-editorWarning-foreground);
    }
    code {
      font-family: var(--vscode-editor-font-family);
      font-size: 12px;
      color: var(--vscode-textLink-foreground);
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">Gitdrasil · Summarized File History</h1>
      <div class="filepath">${escapeHtml(summary.relativePath)}</div>
    </div>
    <button class="btn" id="refreshBtn">Refresh</button>
  </div>

  <div class="grid">
    <div class="card">
      <div class="card-label">Total Revisions</div>
      <div class="card-value">${summary.totalCommits}</div>
      <div class="card-sub">Tracked with --follow</div>
    </div>
    <div class="card">
      <div class="card-label">Cumulative Churn</div>
      <div class="card-value"><span class="add">+${summary.totalAdditions}</span><span class="del">-${summary.totalDeletions}</span></div>
      <div class="card-sub">Net ${summary.totalAdditions - summary.totalDeletions >= 0 ? '+' : ''}${summary.totalAdditions - summary.totalDeletions} lines</div>
    </div>
    <div class="card">
      <div class="card-label">Primary Author</div>
      <div class="card-value" style="font-size:15px">${escapeHtml(summary.primaryAuthor || '—')}</div>
      <div class="card-sub">${summary.contributors.length} contributor${summary.contributors.length === 1 ? '' : 's'}</div>
    </div>
    <div class="card">
      <div class="card-label">Last Modified</div>
      <div class="card-value" style="font-size:13px">${escapeHtml(formatDate(summary.lastCommitAt))}</div>
      <div class="card-sub">First: ${escapeHtml(formatDate(summary.firstCommitAt))}</div>
    </div>
  </div>

  <div class="section-title">Contributor Breakdown</div>
  <div class="contrib-box">
    ${contributorsHtml || '<div class="meta-line">No contributors yet.</div>'}
  </div>

  <div class="section-title">Revision Timeline (${summary.entries.length})</div>
  <table>
    <thead>
      <tr>
        <th style="width:36px">St</th>
        <th style="width:78px">Commit</th>
        <th>Summary</th>
        <th style="width:110px">Churn</th>
        <th style="width:205px;text-align:right">Actions</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="5">No Git history recorded for this file.</td></tr>'}
    </tbody>
  </table>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('refreshBtn')?.addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });
    document.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-action]');
      if (!btn) return;
      vscode.postMessage({
        type: btn.getAttribute('data-action'),
        index: Number(btn.getAttribute('data-index')),
      });
    });
  </script>
</body>
</html>`;
}

export function renderCommitGraphWebviewHtml(overview: RepoOverviewData): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const laneColors = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];

  // Assign deterministic lanes for commits
  const activeLanes: (string | null)[] = [];
  const rowHeight = 36;
  const laneGap = 18;
  const leftPad = 16;

  interface NodePos {
    sha: string;
    row: number;
    lane: number;
    color: string;
  }

  const nodeBySha = new Map<string, NodePos>();
  const nodes: NodePos[] = [];

  overview.recentCommits.forEach((c, row) => {
    let lane = activeLanes.indexOf(c.sha);
    if (lane === -1) {
      lane = activeLanes.indexOf(null);
      if (lane === -1) {
        lane = activeLanes.length;
        activeLanes.push(c.sha);
      } else {
        activeLanes[lane] = c.sha;
      }
    }

    const pos: NodePos = {
      sha: c.sha,
      row,
      lane,
      color: laneColors[lane % laneColors.length],
    };
    nodeBySha.set(c.sha, pos);
    nodes.push(pos);

    if (c.parents.length === 0) {
      activeLanes[lane] = null;
    } else {
      activeLanes[lane] = c.parents[0];
      for (let i = 1; i < c.parents.length; i++) {
        const p = c.parents[i];
        if (!activeLanes.includes(p)) {
          const emptyIdx = activeLanes.indexOf(null);
          if (emptyIdx !== -1) activeLanes[emptyIdx] = p;
          else activeLanes.push(p);
        }
      }
    }
  });

  const maxLane = Math.max(1, ...nodes.map((n) => n.lane + 1));
  const svgWidth = Math.max(72, leftPad * 2 + maxLane * laneGap);
  const svgHeight = Math.max(rowHeight, overview.recentCommits.length * rowHeight);

  const pathsSvg: string[] = [];
  overview.recentCommits.forEach((c) => {
    const from = nodeBySha.get(c.sha);
    if (!from) return;
    const x1 = leftPad + from.lane * laneGap;
    const y1 = from.row * rowHeight + rowHeight / 2;

    for (const pSha of c.parents) {
      const to = nodeBySha.get(pSha);
      if (!to) continue;
      const x2 = leftPad + to.lane * laneGap;
      const y2 = to.row * rowHeight + rowHeight / 2;
      const midY = (y1 + y2) / 2;
      pathsSvg.push(
        `<path d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" fill="none" stroke="${to.color}" stroke-width="2" stroke-opacity="0.8" />`
      );
    }
  });

  const circlesSvg = nodes
    .map((n) => {
      const cx = leftPad + n.lane * laneGap;
      const cy = n.row * rowHeight + rowHeight / 2;
      return `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${n.color}" stroke="var(--vscode-editor-background)" stroke-width="2" />`;
    })
    .join('');

  const rowsHtml = overview.recentCommits
    .map((c) => {
      const refHtml = c.refs
        .slice(0, 3)
        .map((r) => `<span class="ref-tag">${escapeHtml(r)}</span>`)
        .join('');
      return `
        <div class="graph-row">
          <div class="row-subject">${refHtml}<span class="subject">${escapeHtml(c.subject)}</span></div>
          <div class="row-meta"><code>${escapeHtml(c.shortSha)}</code> · ${escapeHtml(c.author)} · ${escapeHtml(formatDate(c.timestamp))}</div>
        </div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <title>Gitdrasil · Commit Graph</title>
  <style>
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      margin: 0;
      padding: 16px 20px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--vscode-panel-border);
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .header h1 { font-size: 15px; margin: 0; }
    .sub { font-size: 12px; color: var(--vscode-descriptionForeground); }
    .graph-wrap {
      display: grid;
      grid-template-columns: ${svgWidth}px 1fr;
      align-items: start;
    }
    .graph-row {
      height: ${rowHeight}px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 0 8px;
      border-bottom: 1px solid var(--vscode-panel-border);
      box-sizing: border-box;
    }
    .graph-row:hover { background: var(--vscode-list-hoverBackground); }
    .row-subject {
      display: flex;
      align-items: center;
      gap: 6px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .subject { overflow: hidden; text-overflow: ellipsis; }
    .ref-tag {
      font-size: 10px;
      font-family: var(--vscode-editor-font-family);
      padding: 1px 6px;
      border-radius: 3px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      flex-shrink: 0;
    }
    .row-meta {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      white-space: nowrap;
      flex-shrink: 0;
    }
    code { color: var(--vscode-textLink-foreground); font-family: var(--vscode-editor-font-family); }
    .btn {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: none;
      border-radius: 3px;
      padding: 4px 10px;
      font-size: 11px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Gitdrasil · Commit Graph</h1>
      <div class="sub">HEAD: ${escapeHtml(overview.currentBranch)} · ${overview.localBranches.length} local branches · ${Object.keys(overview.remotesByOrigin).length} remote origin(s)</div>
    </div>
    <button class="btn" id="refreshBtn">Refresh</button>
  </div>
  <div class="graph-wrap">
    <svg width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}">
      ${pathsSvg.join('')}
      ${circlesSvg}
    </svg>
    <div>
      ${rowsHtml || '<div class="sub">No commits found in this repository.</div>'}
    </div>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    document.getElementById('refreshBtn')?.addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });
  </script>
</body>
</html>`;
}
