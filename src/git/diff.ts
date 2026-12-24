import { ConflictBlock, DiffHunk, DiffLine, FileChange, FileDiff, FileStatus } from './types';

function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  // Avoid trailing empty element if file ends with newline
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

interface RawOp {
  type: 'equal' | 'delete' | 'insert';
  line: string;
  oldIdx: number;
  newIdx: number;
}

/**
 * Myers O(ND) shortest-edit-script line diff.
 * Uses O(D) space per step instead of an O(N*M) DP matrix, keeping memory and CPU
 * tiny for real-world source files while guaranteeing a safe linear fallback on
 * pathological / huge generated files.
 */
function myersDiff(a: string[], b: string[], prefix: number): RawOp[] {
  const n = a.length;
  const m = b.length;
  const max = n + m;
  // Cap edit-distance exploration so massive minified/generated diffs never stall the UI
  const maxD = Math.min(max, 2500);
  const offset = maxD;
  const v = new Int32Array(2 * maxD + 1);
  const trace: Int32Array[] = [];

  let foundD = -1;

  for (let d = 0; d <= maxD; d++) {
    trace.push(v.slice(offset - d, offset + d + 1));

    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;

      if (x >= n && y >= m) {
        foundD = d;
        break;
      }
    }
    if (foundD !== -1) break;
  }

  // Fallback for giant completely-rewritten files exceeding maxD edits
  if (foundD === -1) {
    const fallback: RawOp[] = [];
    for (let i = 0; i < n; i++) {
      fallback.push({ type: 'delete', line: a[i], oldIdx: prefix + i + 1, newIdx: -1 });
    }
    for (let j = 0; j < m; j++) {
      fallback.push({ type: 'insert', line: b[j], oldIdx: -1, newIdx: prefix + j + 1 });
    }
    return fallback;
  }

  // Backtrack shortest edit path from (n, m) to (0, 0)
  const reversed: RawOp[] = [];
  let x = n;
  let y = m;

  for (let d = foundD; d > 0; d--) {
    const prevV = trace[d];
    const k = x - y;
    const prevIdx = (kk: number) => prevV[kk + d];

    let prevK: number;
    if (k === -d || (k !== d && prevIdx(k - 1) < prevIdx(k + 1))) {
      prevK = k + 1;
    } else {
      prevK = k - 1;
    }

    const prevX = prevIdx(prevK);
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x--;
      y--;
      reversed.push({
        type: 'equal',
        line: a[x],
        oldIdx: prefix + x + 1,
        newIdx: prefix + y + 1,
      });
    }

    if (x === prevX) {
      y--;
      reversed.push({
        type: 'insert',
        line: b[y],
        oldIdx: -1,
        newIdx: prefix + y + 1,
      });
    } else {
      x--;
      reversed.push({
        type: 'delete',
        line: a[x],
        oldIdx: prefix + x + 1,
        newIdx: -1,
      });
    }
  }

  while (x > 0 && y > 0) {
    x--;
    y--;
    reversed.push({
      type: 'equal',
      line: a[x],
      oldIdx: prefix + x + 1,
      newIdx: prefix + y + 1,
    });
  }

  reversed.reverse();
  return reversed;
}

/**
 * Fast line diff with common prefix/suffix trimming and Myers O(ND) core.
 */
export function computeRawDiff(oldText: string, newText: string): RawOp[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const n = a.length;
  const m = b.length;

  // Trim common prefix and suffix for speed
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    a[n - 1 - suffix] === b[m - 1 - suffix]
  ) {
    suffix++;
  }

  const ops: RawOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: 'equal', line: a[i], oldIdx: i + 1, newIdx: i + 1 });
  }

  const aMid = a.slice(prefix, n - suffix);
  const bMid = b.slice(prefix, m - suffix);
  const an = aMid.length;
  const bm = bMid.length;

  if (an === 0) {
    for (let j = 0; j < bm; j++) {
      ops.push({ type: 'insert', line: bMid[j], oldIdx: -1, newIdx: prefix + j + 1 });
    }
  } else if (bm === 0) {
    for (let i = 0; i < an; i++) {
      ops.push({ type: 'delete', line: aMid[i], oldIdx: prefix + i + 1, newIdx: -1 });
    }
  } else {
    const midOps = myersDiff(aMid, bMid, prefix);
    for (let idx = 0; idx < midOps.length; idx++) {
      ops.push(midOps[idx]);
    }
  }

  for (let k = 0; k < suffix; k++) {
    const ai = n - suffix + k;
    const bi = m - suffix + k;
    ops.push({ type: 'equal', line: a[ai], oldIdx: ai + 1, newIdx: bi + 1 });
  }

  return ops;
}

export function computeFileDiff(
  path: string,
  oldContent: string,
  newContent: string,
  status: FileStatus,
  contextLines = 3
): FileDiff {
  const ops = computeRawDiff(oldContent, newContent);
  let additions = 0;
  let deletions = 0;

  const changedIndices: number[] = [];
  ops.forEach((op, idx) => {
    if (op.type === 'insert') {
      additions++;
      changedIndices.push(idx);
    } else if (op.type === 'delete') {
      deletions++;
      changedIndices.push(idx);
    }
  });

  if (changedIndices.length === 0) {
    return { path, status, additions: 0, deletions: 0, hunks: [], oldContent, newContent };
  }

  // Group change ranges with contextLines padding
  const ranges: [number, number][] = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    if (ranges.length === 0 || start > ranges[ranges.length - 1][1] + 1) {
      ranges.push([start, end]);
    } else {
      ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], end);
    }
  }

  const hunks: DiffHunk[] = ranges.map(([start, end], hunkIdx) => {
    const slice = ops.slice(start, end + 1);
    const lines: DiffLine[] = slice.map((op) => ({
      type: op.type === 'equal' ? 'context' : op.type === 'insert' ? 'add' : 'delete',
      content: op.line,
      oldLineNo: op.oldIdx > 0 ? op.oldIdx : null,
      newLineNo: op.newIdx > 0 ? op.newIdx : null,
    }));

    const firstOld = lines.find((l) => l.oldLineNo !== null)?.oldLineNo ?? 0;
    const firstNew = lines.find((l) => l.newLineNo !== null)?.newLineNo ?? 0;
    const oldCount = lines.filter((l) => l.type !== 'add').length;
    const newCount = lines.filter((l) => l.type !== 'delete').length;

    return {
      id: `hunk-${hunkIdx}-${firstOld}-${firstNew}`,
      oldStart: firstOld,
      oldCount,
      newStart: firstNew,
      newCount,
      header: `@@ -${firstOld},${oldCount} +${firstNew},${newCount} @@`,
      lines,
    };
  });

  return { path, status, additions, deletions, hunks, oldContent, newContent };
}

/**
 * Applies a single hunk from a diff between oldText -> newText onto oldText (used for hunk staging)
 * or reverses a hunk from newText back toward oldText (used for hunk unstaging/discarding).
 */
export function applySingleHunk(
  oldText: string,
  newText: string,
  targetHunkIndex: number,
  direction: 'forward' | 'reverse'
): string {
  const diff = computeFileDiff('file', oldText, newText, 'modified', 3);
  const hunk = diff.hunks[targetHunkIndex];
  if (!hunk) return direction === 'forward' ? oldText : newText;

  if (direction === 'forward') {
    const oldLines = splitLines(oldText);
    const startIdx = Math.max(0, hunk.oldStart - 1);
    const replacement: string[] = [];
    for (const line of hunk.lines) {
      if (line.type === 'context' || line.type === 'add') {
        replacement.push(line.content);
      }
    }
    const result = [
      ...oldLines.slice(0, startIdx),
      ...replacement,
      ...oldLines.slice(startIdx + hunk.oldCount),
    ];
    return result.join('\n') + (result.length > 0 ? '\n' : '');
  } else {
    const newLines = splitLines(newText);
    const startIdx = Math.max(0, hunk.newStart - 1);
    const replacement: string[] = [];
    for (const line of hunk.lines) {
      if (line.type === 'context' || line.type === 'delete') {
        replacement.push(line.content);
      }
    }
    const result = [
      ...newLines.slice(0, startIdx),
      ...replacement,
      ...newLines.slice(startIdx + hunk.newCount),
    ];
    return result.join('\n') + (result.length > 0 ? '\n' : '');
  }
}

export function diffTrees(
  baseTree: Record<string, string>,
  nextTree: Record<string, string>
): FileChange[] {
  const allPaths = new Set([...Object.keys(baseTree), ...Object.keys(nextTree)]);
  const changes: FileChange[] = [];

  for (const path of Array.from(allPaths).sort()) {
    const inBase = Object.prototype.hasOwnProperty.call(baseTree, path);
    const inNext = Object.prototype.hasOwnProperty.call(nextTree, path);

    if (!inBase && inNext) {
      const lines = splitLines(nextTree[path]).length;
      changes.push({
        path,
        status: 'added',
        oldContent: '',
        newContent: nextTree[path],
        additions: lines,
        deletions: 0,
      });
    } else if (inBase && !inNext) {
      const lines = splitLines(baseTree[path]).length;
      changes.push({
        path,
        status: 'deleted',
        oldContent: baseTree[path],
        newContent: '',
        additions: 0,
        deletions: lines,
      });
    } else if (baseTree[path] !== nextTree[path]) {
      const ops = computeRawDiff(baseTree[path], nextTree[path]);
      let additions = 0;
      let deletions = 0;
      for (const op of ops) {
        if (op.type === 'insert') additions++;
        if (op.type === 'delete') deletions++;
      }
      changes.push({
        path,
        status: 'modified',
        oldContent: baseTree[path],
        newContent: nextTree[path],
        additions,
        deletions,
      });
    }
  }

  return changes;
}

/**
 * Real 3-way line merge comparing base, ours, and theirs.
 * Returns { hasConflict, mergedContent, blocks } for the 3-way conflict resolver UI.
 */
export function threeWayMergeText(
  base: string,
  ours: string,
  theirs: string
): { hasConflict: boolean; mergedContent: string; blocks: ConflictBlock[] } {
  if (ours === theirs) {
    return {
      hasConflict: false,
      mergedContent: ours,
      blocks: [{ id: 'c-0', type: 'common', lines: splitLines(ours) }],
    };
  }
  if (ours === base) {
    return {
      hasConflict: false,
      mergedContent: theirs,
      blocks: [{ id: 'c-0', type: 'common', lines: splitLines(theirs) }],
    };
  }
  if (theirs === base) {
    return {
      hasConflict: false,
      mergedContent: ours,
      blocks: [{ id: 'c-0', type: 'common', lines: splitLines(ours) }],
    };
  }

  const baseLines = splitLines(base);
  const oursLines = splitLines(ours);
  const theirsLines = splitLines(theirs);

  // Build line-by-line mapping from base using diff against ours and theirs
  const oursOps = computeRawDiff(base, ours);
  const theirsOps = computeRawDiff(base, theirs);

  // Map each base line index (0..baseLines.length) to changes before/at it
  type ChunkMap = Map<number, { deleted: boolean; insertedBefore: string[] }>;
  const buildMap = (ops: RawOp[]): ChunkMap => {
    const map: ChunkMap = new Map();
    for (let i = 0; i <= baseLines.length; i++) {
      map.set(i, { deleted: false, insertedBefore: [] });
    }
    let currentBasePos = 0;
    for (const op of ops) {
      if (op.type === 'equal') {
        currentBasePos = op.oldIdx; // 1-based -> moves cursor past this line
      } else if (op.type === 'delete') {
        const entry = map.get(op.oldIdx - 1)!;
        entry.deleted = true;
        currentBasePos = op.oldIdx;
      } else {
        const entry = map.get(currentBasePos)!;
        entry.insertedBefore.push(op.line);
      }
    }
    return map;
  };

  const oMap = buildMap(oursOps);
  const tMap = buildMap(theirsOps);

  const blocks: ConflictBlock[] = [];
  let hasConflict = false;
  let blockCounter = 0;

  const pushCommon = (lines: string[]) => {
    if (lines.length === 0) return;
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'common') {
      last.lines.push(...lines);
    } else {
      blocks.push({ id: `blk-${blockCounter++}`, type: 'common', lines: [...lines] });
    }
  };

  const pushConflict = (bLines: string[], oLines: string[], tLines: string[]) => {
    hasConflict = true;
    const last = blocks[blocks.length - 1];
    if (last && last.type === 'conflict') {
      last.baseLines!.push(...bLines);
      last.oursLines!.push(...oLines);
      last.theirsLines!.push(...tLines);
    } else {
      blocks.push({
        id: `blk-${blockCounter++}`,
        type: 'conflict',
        lines: [],
        baseLines: [...bLines],
        oursLines: [...oLines],
        theirsLines: [...tLines],
        choice: 'ours',
      });
    }
  };

  let i = 0;
  while (i <= baseLines.length) {
    const oEntry = oMap.get(i)!;
    const tEntry = tMap.get(i)!;

    // Check insertions before line i
    const oIns = oEntry.insertedBefore;
    const tIns = tEntry.insertedBefore;
    if (oIns.length > 0 || tIns.length > 0) {
      if (oIns.join('\n') === tIns.join('\n')) {
        pushCommon(oIns);
      } else if (oIns.length === 0) {
        pushCommon(tIns);
      } else if (tIns.length === 0) {
        pushCommon(oIns);
      } else {
        pushConflict([], oIns, tIns);
      }
    }

    if (i < baseLines.length) {
      // Check if either modified or deleted line i (a replacement is delete + insert at i+1)
      const oDel = oEntry.deleted;
      const tDel = tEntry.deleted;

      if (!oDel && !tDel) {
        pushCommon([baseLines[i]]);
      } else if (oDel && tDel) {
        // Both deleted the same base line: look ahead for insertions at i+1 if any
        const nextO = oMap.get(i + 1)!;
        const nextT = tMap.get(i + 1)!;
        if (nextO.insertedBefore.length > 0 && nextT.insertedBefore.length > 0) {
          if (nextO.insertedBefore.join('\n') === nextT.insertedBefore.join('\n')) {
            pushCommon(nextO.insertedBefore);
          } else {
            pushConflict([baseLines[i]], nextO.insertedBefore, nextT.insertedBefore);
          }
          nextO.insertedBefore = [];
          nextT.insertedBefore = [];
        } else if (nextO.insertedBefore.length > 0) {
          pushConflict([baseLines[i]], nextO.insertedBefore, []);
          nextO.insertedBefore = [];
        } else if (nextT.insertedBefore.length > 0) {
          pushConflict([baseLines[i]], [], nextT.insertedBefore);
          nextT.insertedBefore = [];
        }
      } else if (oDel && !tDel) {
        // Ours deleted/modified line i; check if theirs inserted right after
        const nextO = oMap.get(i + 1)!;
        const nextT = tMap.get(i + 1)!;
        if (nextT.insertedBefore.length > 0) {
          pushConflict([baseLines[i]], nextO.insertedBefore, [baseLines[i], ...nextT.insertedBefore]);
          nextO.insertedBefore = [];
          nextT.insertedBefore = [];
        }
        // Otherwise cleanly take ours deletion (and next iteration picks up nextO.insertedBefore)
      } else if (!oDel && tDel) {
        const nextO = oMap.get(i + 1)!;
        const nextT = tMap.get(i + 1)!;
        if (nextO.insertedBefore.length > 0) {
          pushConflict([baseLines[i]], [baseLines[i], ...nextO.insertedBefore], nextT.insertedBefore);
          nextO.insertedBefore = [];
          nextT.insertedBefore = [];
        }
      }
    }
    i++;
  }

  // Fallback if both sides diverged heavily with empty base
  if (!hasConflict && ours !== theirs && baseLines.length === 0) {
    return {
      hasConflict: true,
      mergedContent: ours,
      blocks: [
        {
          id: 'blk-0',
          type: 'conflict',
          lines: [],
          baseLines: [],
          oursLines,
          theirsLines,
          choice: 'ours',
        },
      ],
    };
  }

  const mergedContent = renderResolvedBlocks(blocks);
  return { hasConflict, mergedContent, blocks };
}

export function renderResolvedBlocks(blocks: ConflictBlock[]): string {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.type === 'common') {
      out.push(...b.lines);
    } else {
      if (b.choice === 'ours') {
        out.push(...(b.oursLines ?? []));
      } else if (b.choice === 'theirs') {
        out.push(...(b.theirsLines ?? []));
      } else if (b.choice === 'both') {
        out.push(...(b.oursLines ?? []), ...(b.theirsLines ?? []));
      }
    }
  }
  return out.join('\n') + (out.length > 0 ? '\n' : '');
}
