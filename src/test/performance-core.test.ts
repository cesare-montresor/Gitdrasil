import { describe, expect, it } from 'vitest';
import { applySingleHunk, computeFileDiff, computeRawDiff, threeWayMergeText } from '../git/diff';
import {
  createCommit,
  createWorkingFile,
  editCommitMessage,
  editWorkingFile,
  getFileHistory,
  redoAction,
  stageAll,
  undoAction,
} from '../git/engine';
import { buildCommitGraph } from '../git/graphLayout';
import { createBlankRepo } from '../git/workspaceStorage';
import { hydrateNativeRepo, NativeRepoSnapshot } from '../lib/nativeGitBridge';

describe('Core Performance & Correctness Refactors', () => {
  it('Myers diff produces exact hunks and handles 4,000-line files quickly', () => {
    const baseLines = Array.from({ length: 4000 }, (_, i) => `const line_${i} = ${i};`);
    const nextLines = [...baseLines];
    nextLines[10] = 'const line_10 = 999;';
    nextLines.splice(2500, 1); // delete line_2500
    nextLines.splice(3900, 0, 'const inserted = true;');

    const start = performance.now();
    const diff = computeFileDiff('big.ts', baseLines.join('\n'), nextLines.join('\n'), 'modified', 2);
    const elapsedMs = performance.now() - start;

    expect(diff.additions).toBe(2);
    expect(diff.deletions).toBe(2);
    expect(diff.hunks.length).toBe(3);
    expect(elapsedMs).toBeLessThan(250);

    // Hunk forward & reverse apply round-trip cleanly
    const oldSmall = 'a\nb\nc\nd\n';
    const newSmall = 'a\nB\nc\nd\ne\n';
    const ops = computeRawDiff(oldSmall, newSmall);
    expect(ops.filter((o) => o.type === 'insert').map((o) => o.line)).toEqual(['B', 'e']);
    expect(ops.filter((o) => o.type === 'delete').map((o) => o.line)).toEqual(['b']);

    const applied = applySingleHunk(oldSmall, newSmall, 0, 'forward');
    expect(applied).toBe(newSmall);
    const reverted = applySingleHunk(oldSmall, newSmall, 0, 'reverse');
    expect(reverted).toBe(oldSmall);
  });

  it('3-way merge cleanly merges non-overlapping edits and flags conflicts', () => {
    const base = 'line1\nline2\nline3\nline4\n';
    const ours = 'line1-ours\nline2\nline3\nline4\n';
    const theirs = 'line1\nline2\nline3\nline4-theirs\n';

    const clean = threeWayMergeText(base, ours, theirs);
    expect(clean.hasConflict).toBe(false);
    expect(clean.mergedContent).toBe('line1-ours\nline2\nline3\nline4-theirs\n');

    const conflict = threeWayMergeText(base, 'ours-a\nline2\n', 'theirs-b\nline2\n');
    expect(conflict.hasConflict).toBe(true);
  });

  it('structural-sharing undo/redo isolates mutations while sharing immutable commits', () => {
    let repo = createBlankRepo('perf-repo');
    const initialCommitId = Object.keys(repo.commits)[0];
    const initialCommitRef = repo.commits[initialCommitId];

    repo = createWorkingFile(repo, 'src/app.ts', 'export function hello() { return 1; }\n').repo;
    repo = stageAll(repo).repo;
    repo = createCommit(repo, 'feat: add app', '', { amend: false, autoStage: false }).repo;

    // Initial commit object reference is structurally shared (not deep-cloned)
    expect(repo.commits[initialCommitId]).toBe(initialCommitRef);

    const newCommitId = repo.branches.main.commitId;
    repo = editCommitMessage(repo, newCommitId, 'feat: add app module').repo;
    expect(repo.commits[newCommitId].summary).toBe('feat: add app module');

    // Undo restores previous summary without aliasing
    const undone = undoAction(repo);
    expect(undone.ok).toBe(true);
    expect(undone.repo.commits[newCommitId].summary).toBe('feat: add app');

    // Redo restores edited summary
    const redone = redoAction(undone.repo);
    expect(redone.ok).toBe(true);
    expect(redone.repo.commits[newCommitId].summary).toBe('feat: add app module');

    // File history extracts changed symbols cleanly using single diff pass
    const hist = getFileHistory(redone.repo, 'src/app.ts');
    expect(hist.entries.length).toBe(1);
    expect(hist.entries[0].changedSymbols).toContain('hello');
  });

  it('hydrateNativeRepo applies delta index/working overrides and shares headFiles across commits', () => {
    const snap: NativeRepoSnapshot = {
      path: '/tmp/sample-repo',
      name: 'sample-repo',
      remoteUrl: 'https://github.com/org/sample-repo.git',
      defaultBranch: 'main',
      currentBranch: 'main',
      headCommitId: 'aaaaaaa111111111111111111111111111111111',
      commits: [
        {
          id: 'aaaaaaa111111111111111111111111111111111',
          shortId: 'aaaaaaa',
          summary: 'second',
          body: '',
          authorName: 'Alice',
          authorEmail: 'alice@example.com',
          timestamp: 2000,
          parents: ['bbbbbbb111111111111111111111111111111111'],
        },
        {
          id: 'bbbbbbb111111111111111111111111111111111',
          shortId: 'bbbbbbb',
          summary: 'first',
          body: '',
          authorName: 'Alice',
          authorEmail: 'alice@example.com',
          timestamp: 1000,
          parents: [],
        },
      ],
      branches: [
        {
          name: 'main',
          commitId: 'aaaaaaa111111111111111111111111111111111',
          isRemote: false,
        },
      ],
      tags: [],
      stashes: [],
      remotes: ['origin'],
      statuses: [],
      headFiles: {
        'keep.txt': 'unchanged\n',
        'staged.txt': 'v1\n',
        'deleted.txt': 'bye\n',
      },
      indexOverrides: {
        'staged.txt': 'v2-staged\n',
        'deleted.txt': null,
      },
      workingOverrides: {
        'staged.txt': 'v3-working\n',
        'new.txt': 'fresh\n',
      },
    };

    const hydrated = hydrateNativeRepo(snap);
    // Non-HEAD commit shares headFiles reference instead of duplicating it
    expect(hydrated.commits['bbbbbbb111111111111111111111111111111111'].files).toBe(
      hydrated.commits['aaaaaaa111111111111111111111111111111111'].files
    );
    expect(hydrated.stagingIndex).toEqual({
      'keep.txt': 'unchanged\n',
      'staged.txt': 'v2-staged\n',
    });
    expect(hydrated.workingTree).toEqual({
      'keep.txt': 'unchanged\n',
      'staged.txt': 'v3-working\n',
      'new.txt': 'fresh\n',
    });

    // Binary max-heap topological ordering places child before parent
    const graph = buildCommitGraph(hydrated, { hasWipChanges: false });
    expect(graph.rows.map((r) => r.id)).toEqual([
      'aaaaaaa111111111111111111111111111111111',
      'bbbbbbb111111111111111111111111111111111',
    ]);
  });

  it('editWorkingFile + undo keeps workingTree snapshots completely independent', () => {
    let repo = createBlankRepo('edit-test');
    repo = editWorkingFile(repo, 'README.md', '# Updated\n').repo;
    expect(repo.workingTree['README.md']).toBe('# Updated\n');
    const prev = undoAction(repo).repo;
    expect(prev.workingTree['README.md']).toContain('Initialized with Gitdrasil');
  });
});
