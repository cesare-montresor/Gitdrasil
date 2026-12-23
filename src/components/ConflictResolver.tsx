import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns3,
  GitMerge,
  Loader2,
  Wand2,
} from 'lucide-react';
import { MergeState } from '../git/types';
import {
  AiProviderBackend,
  ConflictAdviceResponse,
  requestAiConflictAdvice,
} from '../lib/apiClient';

interface ConflictResolverProps {
  mergeState: MergeState;
  activePath: string;
  aiBackend: AiProviderBackend;
  onSelectPath: (path: string) => void;
  onChooseBlock: (path: string, blockId: string, choice: 'ours' | 'theirs' | 'both') => void;
  onChooseAllBlocks: (path: string, choice: 'ours' | 'theirs' | 'both') => void;
  onEditOutput: (path: string, content: string) => void;
  onMarkResolved: (path: string) => void;
  onCompleteMerge: () => void;
  onAbortMerge: () => void;
  onClose: () => void;
  defaultShowBase?: boolean;
  codeFontSize?: 12 | 13 | 14;
}

export const ConflictResolver: React.FC<ConflictResolverProps> = ({
  mergeState,
  activePath,
  aiBackend,
  onSelectPath,
  onChooseBlock,
  onChooseAllBlocks,
  onEditOutput,
  onMarkResolved,
  onCompleteMerge,
  onAbortMerge,
  onClose,
  defaultShowBase = true,
  codeFontSize = 12,
}) => {
  const [showBasePane, setShowBasePane] = useState(defaultShowBase);
  useEffect(() => {
    setShowBasePane(defaultShowBase);
  }, [defaultShowBase]);
  const [activeConflictIdx, setActiveConflictIdx] = useState(0);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAdviceByPath, setAiAdviceByPath] = useState<Record<string, ConflictAdviceResponse>>({});

  const files = Object.values(mergeState.conflicts);
  const current = mergeState.conflicts[activePath] ?? files[0];
  const allResolved = files.every((f) => f.resolved);

  const conflictBlocks = useMemo(
    () => (current ? current.blocks.filter((b) => b.type === 'conflict') : []),
    [current]
  );

  if (!current) return null;

  const advice = aiAdviceByPath[current.path] ?? null;
  const hunkAdviceMap = new Map(
    (advice?.hunkAdvice ?? []).map((h) => [h.blockId, h])
  );

  const handleRequestAiAdvice = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await requestAiConflictAdvice({
        backend: aiBackend,
        path: current.path,
        targetBranch: mergeState.targetBranch,
        sourceBranch: mergeState.sourceBranch,
        baseContent: current.baseContent,
        oursContent: current.oursContent,
        theirsContent: current.theirsContent,
        conflictBlocks: conflictBlocks.map((b) => ({
          id: b.id,
          baseLines: b.baseLines ?? [],
          oursLines: b.oursLines ?? [],
          theirsLines: b.theirsLines ?? [],
        })),
      });
      setAiAdviceByPath((prev) => ({ ...prev, [current.path]: result }));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to fetch conflict advice.');
    } finally {
      setAiLoading(false);
    }
  };

  const jumpConflict = (delta: number) => {
    if (conflictBlocks.length === 0) return;
    const nextIdx = (activeConflictIdx + delta + conflictBlocks.length) % conflictBlocks.length;
    setActiveConflictIdx(nextIdx);
    const targetId = conflictBlocks[nextIdx]?.id;
    if (targetId) {
      document.getElementById(`conflict-block-${targetId}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Primary Top Bar */}
      <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-3 bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#232A3C] shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>
          <div className="h-4 w-px bg-[#CBD5E1] dark:bg-[#2E364A] shrink-0" />
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Smart 3-Way Merge Editor
          </span>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
            {current.path}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {files.length > 1 && (
            <select
              value={current.path}
              onChange={(e) => {
                onSelectPath(e.target.value);
                setActiveConflictIdx(0);
              }}
              className="h-7 px-2 text-xs font-mono rounded bg-white dark:bg-[#1D2332] border border-[#CBD5E1] dark:border-[#343E54] text-slate-800 dark:text-slate-100"
            >
              {files.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.resolved ? '✓ ' : '! '}
                  {f.path}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setShowBasePane((v) => !v)}
            title="Toggle Base (Common Ancestor) middle pane"
            className={`flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
              showBasePane
                ? 'bg-teal-600/12 border-teal-500/45 text-teal-700 dark:text-teal-300'
                : 'bg-white dark:bg-[#1D2332] border-[#CBD5E1] dark:border-[#343E54] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span>{showBasePane ? '3-Way (Base On)' : '2-Way'}</span>
          </button>

          <button
            type="button"
            disabled={aiLoading}
            onClick={handleRequestAiAdvice}
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-slate-900 dark:bg-teal-500/18 text-white dark:text-teal-200 border border-slate-800 dark:border-teal-500/45 hover:bg-slate-800 dark:hover:bg-teal-500/28 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bot className="w-3.5 h-3.5" />
            )}
            <span>{aiLoading ? 'Analyzing...' : 'AI Merge Advisor'}</span>
          </button>

          <button
            type="button"
            onClick={onAbortMerge}
            className="h-7 px-2.5 rounded-md text-xs font-medium border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/12 whitespace-nowrap"
          >
            Abort
          </button>

          {!current.resolved ? (
            <button
              type="button"
              onClick={() => onMarkResolved(current.path)}
              className="flex items-center gap-1.5 h-7 px-3 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Mark Resolved</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!allResolved}
              onClick={onCompleteMerge}
              className={`flex items-center gap-1.5 h-7 px-3 rounded-md text-xs font-semibold whitespace-nowrap ${
                allResolved
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-200 dark:bg-[#232A3C] text-slate-400 cursor-not-allowed'
              }`}
            >
              <GitMerge className="w-3.5 h-3.5" />
              <span>Commit Merge</span>
            </button>
          )}
        </div>
      </div>

      {/* Conflict Navigation + Bulk Actions Sub-bar */}
      <div className="shrink-0 h-9 px-3 flex items-center justify-between gap-3 bg-[#F1F5F9] dark:bg-[#141822] border-b border-[#E2E8F0] dark:border-[#242B3C] text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
            {conflictBlocks.length > 0
              ? `Conflict ${Math.min(activeConflictIdx + 1, conflictBlocks.length)} of ${conflictBlocks.length}`
              : 'No remaining conflict blocks'}
          </span>
          {conflictBlocks.length > 1 && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => jumpConflict(-1)}
                title="Previous conflict"
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#242C3E] text-slate-600 dark:text-slate-300"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => jumpConflict(1)}
                title="Next conflict"
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#242C3E] text-slate-600 dark:text-slate-300"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">Bulk:</span>
          <button
            type="button"
            onClick={() => onChooseAllBlocks(current.path, 'ours')}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-white dark:bg-[#1E2536] border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500"
          >
            All Current
          </button>
          <button
            type="button"
            onClick={() => onChooseAllBlocks(current.path, 'theirs')}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-white dark:bg-[#1E2536] border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-sky-500"
          >
            All Incoming
          </button>
          <button
            type="button"
            onClick={() => onChooseAllBlocks(current.path, 'both')}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-white dark:bg-[#1E2536] border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-amber-500"
          >
            Keep Both
          </button>
        </div>
      </div>

      {/* AI Merge Advisor Banner (when loaded or errored) */}
      {(advice || aiError) && (
        <div className="shrink-0 px-4 py-3 bg-[#F8FAFC] dark:bg-[#171C28] border-b border-[#CBD5E1] dark:border-[#2A3347] text-xs space-y-2">
          {aiError ? (
            <div className="text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
              <span>{aiError}</span>
              <button
                type="button"
                onClick={() => setAiError(null)}
                className="underline text-[11px]"
              >
                Dismiss
              </button>
            </div>
          ) : (
            advice && (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Bot className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        AI Conflict Advisor
                      </span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span
                        className={`font-medium capitalize ${
                          advice.riskLevel === 'high'
                            ? 'text-rose-600 dark:text-rose-400'
                            : advice.riskLevel === 'medium'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {advice.riskLevel} risk
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                      {advice.summary} {advice.recommendation}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onEditOutput(current.path, advice.suggestedMergedContent)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>Apply Smart Resolution</span>
                  </button>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* 3-Way (or 2-Way) Pane Grid */}
      <div
        className={`flex-1 min-h-0 grid ${
          showBasePane ? 'grid-cols-3' : 'grid-cols-2'
        } divide-x divide-[#CBD5E1] dark:divide-[#262D3D] overflow-hidden`}
      >
        {/* PANE 1: CURRENT (OURS / HEAD) */}
        <div className="flex flex-col min-h-0">
          <div className="shrink-0 px-3 py-1.5 text-xs font-medium bg-teal-500/10 border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between">
            <span className="font-mono text-teal-700 dark:text-teal-300 truncate">
              Current ({mergeState.targetBranch})
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">HEAD</span>
          </div>
          <div
            style={{ fontSize: `${codeFontSize}px` }}
            className="flex-1 overflow-y-auto font-mono leading-5"
          >
            {current.blocks.map((block) => {
              const hint = hunkAdviceMap.get(block.id);
              return block.type === 'common' ? (
                <div key={`o-${block.id}`} className="px-3 py-1 text-slate-600 dark:text-slate-400">
                  {block.lines.map((l, i) => (
                    <div key={i} className="whitespace-pre">
                      {l || ' '}
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={`o-${block.id}`}
                  id={`conflict-block-${block.id}`}
                  className={`border-y transition-colors ${
                    block.choice === 'ours' || block.choice === 'both'
                      ? 'bg-teal-500/14 border-teal-500/50'
                      : 'bg-slate-100/80 dark:bg-[#191E2A] border-[#E2E8F0] dark:border-[#2A3245] opacity-70'
                  }`}
                >
                  <div className="px-2.5 py-1 flex items-center justify-between gap-1 text-[11px] font-sans border-b border-teal-500/20">
                    <span className="font-semibold text-teal-700 dark:text-teal-300 truncate">
                      Current
                      {hint?.recommendedChoice === 'ours' ? ' · AI Pick' : ''}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onChooseBlock(current.path, block.id, 'ours')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          block.choice === 'ours'
                            ? 'bg-teal-600 text-white'
                            : 'bg-white dark:bg-[#232A3C] text-slate-700 dark:text-slate-200 hover:bg-teal-600 hover:text-white'
                        }`}
                      >
                        Use
                      </button>
                      <button
                        type="button"
                        onClick={() => onChooseBlock(current.path, block.id, 'both')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          block.choice === 'both'
                            ? 'bg-amber-600 text-white'
                            : 'bg-white dark:bg-[#232A3C] text-slate-700 dark:text-slate-200 hover:bg-amber-600 hover:text-white'
                        }`}
                      >
                        Both
                      </button>
                    </div>
                  </div>
                  <div className="px-3 py-1.5 text-slate-900 dark:text-slate-100">
                    {(block.oursLines ?? []).map((l, i) => (
                      <div key={i} className="whitespace-pre">
                        {l || ' '}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* PANE 2 (OPTIONAL): BASE (COMMON ANCESTOR) */}
        {showBasePane && (
          <div className="flex flex-col min-h-0 bg-[#F8FAFC]/60 dark:bg-[#11141C]">
            <div className="shrink-0 px-3 py-1.5 text-xs font-medium bg-slate-200/60 dark:bg-[#1B202E] border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between">
              <span className="font-mono text-slate-700 dark:text-slate-300 truncate">
                Base (Common Ancestor)
              </span>
              <span className="text-[11px] font-mono text-slate-500">MERGE-BASE</span>
            </div>
            <div
              style={{ fontSize: `${codeFontSize}px` }}
              className="flex-1 overflow-y-auto font-mono leading-5"
            >
              {current.blocks.map((block) => {
                const hint = hunkAdviceMap.get(block.id);
                return block.type === 'common' ? (
                  <div key={`b-${block.id}`} className="px-3 py-1 text-slate-500 dark:text-slate-500">
                    {block.lines.map((l, i) => (
                      <div key={i} className="whitespace-pre">
                        {l || ' '}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    key={`b-${block.id}`}
                    className="border-y border-amber-500/35 bg-amber-500/8"
                  >
                    <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-sans border-b border-amber-500/20 text-amber-700 dark:text-amber-300">
                      <span className="font-semibold">Original Base</span>
                      {hint && (
                        <span className="text-[10px] truncate max-w-[160px]" title={hint.reason}>
                          AI: {hint.recommendedChoice}
                        </span>
                      )}
                    </div>
                    <div className="px-3 py-1.5 text-slate-700 dark:text-slate-300">
                      {(block.baseLines ?? []).length > 0 ? (
                        (block.baseLines ?? []).map((l, i) => (
                          <div key={i} className="whitespace-pre">
                            {l || ' '}
                          </div>
                        ))
                      ) : (
                        <div className="italic text-slate-400 text-[11px]">(added in both branches)</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PANE 3: INCOMING (THEIRS) */}
        <div className="flex flex-col min-h-0">
          <div className="shrink-0 px-3 py-1.5 text-xs font-medium bg-sky-500/10 border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between">
            <span className="font-mono text-sky-700 dark:text-sky-300 truncate">
              Incoming ({mergeState.sourceBranch})
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {mergeState.sourceCommitId.slice(0, 7)}
            </span>
          </div>
          <div
            style={{ fontSize: `${codeFontSize}px` }}
            className="flex-1 overflow-y-auto font-mono leading-5"
          >
            {current.blocks.map((block) => {
              const hint = hunkAdviceMap.get(block.id);
              return block.type === 'common' ? (
                <div key={`t-${block.id}`} className="px-3 py-1 text-slate-600 dark:text-slate-400">
                  {block.lines.map((l, i) => (
                    <div key={i} className="whitespace-pre">
                      {l || ' '}
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={`t-${block.id}`}
                  className={`border-y transition-colors ${
                    block.choice === 'theirs' || block.choice === 'both'
                      ? 'bg-sky-500/14 border-sky-500/50'
                      : 'bg-slate-100/80 dark:bg-[#191E2A] border-[#E2E8F0] dark:border-[#2A3245] opacity-70'
                  }`}
                >
                  <div className="px-2.5 py-1 flex items-center justify-between gap-1 text-[11px] font-sans border-b border-sky-500/20">
                    <span className="font-semibold text-sky-700 dark:text-sky-300 truncate">
                      Incoming
                      {hint?.recommendedChoice === 'theirs' ? ' · AI Pick' : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChooseBlock(current.path, block.id, 'theirs')}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0 ${
                        block.choice === 'theirs'
                          ? 'bg-sky-600 text-white'
                          : 'bg-white dark:bg-[#232A3C] text-slate-700 dark:text-slate-200 hover:bg-sky-600 hover:text-white'
                      }`}
                    >
                      Use
                    </button>
                  </div>
                  <div className="px-3 py-1.5 text-slate-900 dark:text-slate-100">
                    {(block.theirsLines ?? []).map((l, i) => (
                      <div key={i} className="whitespace-pre">
                        {l || ' '}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Live Editable Output Editor */}
      <div className="h-[34%] shrink-0 flex flex-col border-t-2 border-[#CBD5E1] dark:border-[#2E364A]">
        <div className="shrink-0 px-3 py-1.5 bg-[#F8FAFC] dark:bg-[#161A24] border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Resolved Output ({current.path})
            </span>
            {current.resolved && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="w-3 h-3" /> Staged
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Click hunks above, apply AI smart resolution, or edit lines manually
          </span>
        </div>
        <textarea
          value={current.resolvedContent}
          onChange={(e) => onEditOutput(current.path, e.target.value)}
          spellCheck={false}
          style={{ fontSize: `${codeFontSize}px` }}
          className="flex-1 w-full p-3 font-mono leading-5 bg-white dark:bg-[#11141B] text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
        />
      </div>
    </div>
  );
};
