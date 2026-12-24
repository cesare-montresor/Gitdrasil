import { GraphConnector, GraphRow, RepoState } from './types';

export const LANE_COLORS = [
  '#14B8A6', // Seafoam Teal (primary / main)
  '#38BDF8', // Sky Blue (features)
  '#F59E0B', // Amber (releases / hotfixes)
  '#F43F5E', // Coral Rose (bugfixes)
  '#A78BFA', // Soft Violet (infra / experiments)
  '#34D399', // Emerald (pull requests)
  '#FB923C', // Tangerine
  '#60A5FA', // Periwinkle
];

export function getHeadCommitId(repo: RepoState): string | null {
  if (repo.head.type === 'detached') {
    return repo.commits[repo.head.commitId] ? repo.head.commitId : null;
  }
  const branch = repo.branches[repo.head.ref];
  return branch ? branch.commitId : null;
}

export function getCommitAncestors(
  repo: RepoState,
  startCommitIds: string[]
): Set<string> {
  const visited = new Set<string>();
  const stack = [...startCommitIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (!id || visited.has(id) || !repo.commits[id]) continue;
    visited.add(id);
    for (const p of repo.commits[id].parents) {
      stack.push(p);
    }
  }
  return visited;
}

export interface GraphFilterOptions {
  searchQuery?: string;
  soloBranches?: Set<string>;
  hiddenBranches?: Set<string>;
  hasWipChanges: boolean;
  laneColors?: string[];
}

/**
 * Computes a deterministic, GitKraken-style multi-lane DAG commit graph.
 * Uses topological ordering biased by timestamp so children always render above parents,
 * then assigns persistent lane rails with clean Bezier merge/fork connectors.
 */
export function buildCommitGraph(
  repo: RepoState,
  options: GraphFilterOptions
): { rows: GraphRow[]; maxLanes: number } {
  const { searchQuery = '', soloBranches, hiddenBranches, hasWipChanges } = options;

  // Determine which refs are visible
  const visibleTipCommitIds: string[] = [];
  const localBranchNames = Object.keys(repo.branches);
  const remoteBranchNames = Object.keys(repo.remoteBranches);

  const isSoloActive = soloBranches && soloBranches.size > 0;

  for (const name of localBranchNames) {
    if (isSoloActive) {
      if (soloBranches.has(name)) visibleTipCommitIds.push(repo.branches[name].commitId);
    } else if (!hiddenBranches?.has(name)) {
      visibleTipCommitIds.push(repo.branches[name].commitId);
    }
  }

  for (const fullName of remoteBranchNames) {
    if (isSoloActive) {
      if (soloBranches.has(fullName)) {
        visibleTipCommitIds.push(repo.remoteBranches[fullName].commitId);
      }
    } else if (!hiddenBranches?.has(fullName)) {
      visibleTipCommitIds.push(repo.remoteBranches[fullName].commitId);
    }
  }

  const headCommitId = getHeadCommitId(repo);
  if (headCommitId && !isSoloActive) {
    visibleTipCommitIds.push(headCommitId);
  }

  // Also include commits pointed to by tags when not soloing
  if (!isSoloActive) {
    for (const tag of Object.values(repo.tags)) {
      visibleTipCommitIds.push(tag.commitId);
    }
  }

  const reachableIds =
    visibleTipCommitIds.length > 0
      ? getCommitAncestors(repo, visibleTipCommitIds)
      : new Set(Object.keys(repo.commits));

  // Topological sort (Kahn's algorithm on child -> parent graph, picking newest timestamp first)
  const inDegree = new Map<string, number>();
  const childrenMap = new Map<string, string[]>();

  for (const id of reachableIds) {
    inDegree.set(id, 0);
    childrenMap.set(id, []);
  }

  for (const id of reachableIds) {
    const commit = repo.commits[id];
    if (!commit) continue;
    for (const p of commit.parents) {
      if (reachableIds.has(p)) {
        inDegree.set(p, (inDegree.get(p) ?? 0) + 1);
        childrenMap.get(id)!.push(p);
      }
    }
  }

  // Binary max-heap keyed by commit timestamp for O(V log W) topological ordering
  const heap: string[] = [];
  const tsOf = (id: string) => repo.commits[id]?.timestamp ?? 0;
  const heapPush = (id: string) => {
    heap.push(id);
    let idx = heap.length - 1;
    const ts = tsOf(id);
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (tsOf(heap[parent]) >= ts) break;
      heap[idx] = heap[parent];
      idx = parent;
    }
    heap[idx] = id;
  };
  const heapPop = (): string => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      let idx = 0;
      const lastTs = tsOf(last);
      const len = heap.length;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let largest = idx;
        let largestTs = lastTs;
        if (left < len && tsOf(heap[left]) > largestTs) {
          largest = left;
          largestTs = tsOf(heap[left]);
        }
        if (right < len && tsOf(heap[right]) > largestTs) {
          largest = right;
        }
        if (largest === idx) break;
        heap[idx] = heap[largest];
        idx = largest;
      }
      heap[idx] = last;
    }
    return top;
  };

  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) heapPush(id);
  }

  const orderedIds: string[] = [];
  while (heap.length > 0) {
    const next = heapPop();
    orderedIds.push(next);
    for (const p of childrenMap.get(next) ?? []) {
      const d = (inDegree.get(p) ?? 1) - 1;
      inDegree.set(p, d);
      if (d === 0) heapPush(p);
    }
  }

  // Index refs by commitId
  const localByCommit = new Map<string, string[]>();
  for (const [name, br] of Object.entries(repo.branches)) {
    const arr = localByCommit.get(br.commitId) ?? [];
    arr.push(name);
    localByCommit.set(br.commitId, arr);
  }

  const remoteByCommit = new Map<string, string[]>();
  for (const [fullName, rbr] of Object.entries(repo.remoteBranches)) {
    const arr = remoteByCommit.get(rbr.commitId) ?? [];
    arr.push(fullName);
    remoteByCommit.set(rbr.commitId, arr);
  }

  const tagsByCommit = new Map<string, string[]>();
  for (const tag of Object.values(repo.tags)) {
    const arr = tagsByCommit.get(tag.commitId) ?? [];
    arr.push(tag.name);
    tagsByCommit.set(tag.commitId, arr);
  }

  const stashCountByCommit = new Map<string, number>();
  for (const st of repo.stashes) {
    stashCountByCommit.set(st.baseCommitId, (stashCountByCommit.get(st.baseCommitId) ?? 0) + 1);
  }

  // Lane allocation state: each slot holds expected next commitId (or null if free) + lane color
  interface LaneSlot {
    expectedCommitId: string | null;
    color: string;
  }
  const slots: LaneSlot[] = [];
  let nextColorIdx = 0;

  const activePalette =
    options.laneColors && options.laneColors.length > 0 ? options.laneColors : LANE_COLORS;
  const remapBranchColor = (rawColor?: string): string => {
    if (!rawColor) return activePalette[0];
    const idx = LANE_COLORS.findIndex((c) => c.toLowerCase() === rawColor.toLowerCase());
    if (idx !== -1) return activePalette[idx % activePalette.length];
    return rawColor;
  };

  const pickColor = (preferredCommitId?: string): string => {
    if (preferredCommitId) {
      const locals = localByCommit.get(preferredCommitId) ?? [];
      if (locals.includes(repo.defaultBranch)) return activePalette[0];
      for (const bName of locals) {
        if (repo.branches[bName]?.color) return remapBranchColor(repo.branches[bName].color);
      }
    }
    const c = activePalette[nextColorIdx % activePalette.length];
    nextColorIdx++;
    return c;
  };

  const allocateLane = (commitId: string, color?: string): number => {
    const freeIdx = slots.findIndex((s) => s.expectedCommitId === null);
    const chosenColor = color ?? pickColor(commitId);
    if (freeIdx !== -1) {
      slots[freeIdx] = { expectedCommitId: commitId, color: chosenColor };
      return freeIdx;
    }
    slots.push({ expectedCommitId: commitId, color: chosenColor });
    return slots.length - 1;
  };

  let maxLanes = 1;
  const rows: GraphRow[] = [];

  // Optional WIP synthetic node at top if there are uncommitted changes or merge in progress
  const showWip = hasWipChanges && !searchQuery.trim();
  if (showWip && headCommitId && reachableIds.has(headCommitId)) {
    const wipColor =
      repo.head.type === 'branch' && repo.branches[repo.head.ref]?.color
        ? remapBranchColor(repo.branches[repo.head.ref].color)
        : activePalette[0];
    const wipLane = allocateLane(headCommitId, wipColor);
    rows.push({
      type: 'wip',
      id: '__WIP__',
      lane: wipLane,
      color: wipColor,
      passingLanes: [],
      incomingLines: [],
      outgoingLines: [{ fromLane: wipLane, toLane: wipLane, color: wipColor, dashed: true }],
      localBranches: [],
      remoteBranches: [],
      tags: [],
      isHead: false,
      isMergeCommit: false,
    });
  }

  for (const commitId of orderedIds) {
    const commit = repo.commits[commitId];
    if (!commit) continue;

    // Find all lanes currently expecting this commitId
    const matchingLanes: number[] = [];
    slots.forEach((slot, idx) => {
      if (slot.expectedCommitId === commitId) {
        matchingLanes.push(idx);
      }
    });

    let lane: number;
    let color: string;
    const incomingLines: GraphConnector[] = [];

    if (matchingLanes.length > 0) {
      lane = matchingLanes[0];
      color = slots[lane].color;

      // All matching lanes converge into `lane`
      for (const mLane of matchingLanes) {
        incomingLines.push({
          fromLane: mLane,
          toLane: lane,
          color: slots[mLane].color,
          dashed: rows.length === 1 && rows[0].type === 'wip' && mLane === rows[0].lane,
        });
        if (mLane !== lane) {
          slots[mLane].expectedCommitId = null;
        }
      }
    } else {
      // Fresh branch tip starting on this row
      color = pickColor(commitId);
      lane = allocateLane(commitId, color);
    }

    // Passing lanes: active lanes that are NOT this commit's lane
    const passingLanes: { lane: number; color: string }[] = [];
    slots.forEach((slot, idx) => {
      if (idx !== lane && slot.expectedCommitId !== null) {
        passingLanes.push({ lane: idx, color: slot.color });
      }
    });

    // Assign outgoing edges to parent commits
    const outgoingLines: GraphConnector[] = [];
    const validParents = commit.parents.filter((p) => reachableIds.has(p));

    if (validParents.length === 0) {
      // Root commit ends this lane
      slots[lane].expectedCommitId = null;
    } else {
      // First parent stays on current lane unless another lower-index lane already tracks it
      const firstParent = validParents[0];
      const existingFirstLane = slots.findIndex(
        (s, idx) => idx !== lane && s.expectedCommitId === firstParent
      );

      if (existingFirstLane !== -1 && existingFirstLane < lane) {
        // Merge back into existing earlier lane
        outgoingLines.push({ fromLane: lane, toLane: existingFirstLane, color });
        slots[lane].expectedCommitId = null;
      } else {
        slots[lane].expectedCommitId = firstParent;
        outgoingLines.push({ fromLane: lane, toLane: lane, color });
      }

      // Secondary parents (merge commits!)
      for (let pIdx = 1; pIdx < validParents.length; pIdx++) {
        const parentId = validParents[pIdx];
        const existingParentLane = slots.findIndex((s) => s.expectedCommitId === parentId);
        if (existingParentLane !== -1) {
          outgoingLines.push({
            fromLane: lane,
            toLane: existingParentLane,
            color: slots[existingParentLane].color,
          });
        } else {
          const newParentColor = pickColor(parentId);
          const newLane = allocateLane(parentId, newParentColor);
          outgoingLines.push({
            fromLane: lane,
            toLane: newLane,
            color: newParentColor,
          });
        }
      }
    }

    // Trim trailing empty slots to keep graph compact
    while (slots.length > 0 && slots[slots.length - 1].expectedCommitId === null) {
      slots.pop();
    }

    maxLanes = Math.max(maxLanes, lane + 1, slots.length);
    for (const conn of [...incomingLines, ...outgoingLines]) {
      maxLanes = Math.max(maxLanes, conn.fromLane + 1, conn.toLane + 1);
    }

    rows.push({
      type: 'commit',
      id: commitId,
      commit,
      lane,
      color,
      passingLanes,
      incomingLines,
      outgoingLines,
      localBranches: localByCommit.get(commitId) ?? [],
      remoteBranches: remoteByCommit.get(commitId) ?? [],
      tags: tagsByCommit.get(commitId) ?? [],
      isHead: headCommitId === commitId,
      isMergeCommit: commit.parents.length > 1,
      stashCount: stashCountByCommit.get(commitId) ?? 0,
    });
  }

  // Apply text search filter if active (keeps matching rows while preserving their graph visual lane)
  const q = searchQuery.trim().toLowerCase();
  if (q) {
    const filtered = rows.filter((r) => {
      if (r.type === 'wip') return false;
      const c = r.commit!;
      return (
        c.summary.toLowerCase().includes(q) ||
        c.body.toLowerCase().includes(q) ||
        c.shortId.toLowerCase().includes(q) ||
        c.author.name.toLowerCase().includes(q) ||
        r.localBranches.some((b) => b.toLowerCase().includes(q)) ||
        r.remoteBranches.some((b) => b.toLowerCase().includes(q)) ||
        r.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return { rows: filtered, maxLanes };
  }

  return { rows, maxLanes };
}
