import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  FileCode2,
  GitCommitHorizontal,
  History,
  Loader2,
  RotateCcw,
  Users,
} from 'lucide-react';
import { computeFileDiff } from '../git/diff';
import { getAllRepoFilePaths, getFileHistory, getHeadFiles } from '../git/engine';
import { RepoState } from '../git/types';
import {
  AiProviderBackend,
  FileHistoryAiSummaryResponse,
  requestAiFileHistorySummary,
} from '../lib/apiClient';

interface FileHistoryViewProps {
  repo: RepoState;
  filePath: string;
  initialCommitId?: string | null;
  backToSnapshotLabel?: string | null;
  aiBackend: AiProviderBackend;
  diffFontSize?: 12 | 13 | 14;
  diffLineWrap?: boolean;
  dateFormat?: 'relative' | 'iso';
  onChangeFile: (path: string) => void;
  onSelectCommitInGraph: (sha: string) => void;
  onRestoreVersion: (path: string, content: string, shortSha: string) => void;
  onNotify: (msg: string, ok?: boolean) => void;
  onBackToSnapshot?: () => void;
  onClose: () => void;
}

type InspectMode = 'commit-diff' | 'vs-head' | 'snapshot';

function formatDate(timestamp: number, mode: 'relative' | 'iso'): string {
  if (mode === 'iso') {
    const d = new Date(timestamp);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const FileHistoryView: React.FC<FileHistoryViewProps> = ({
  repo,
  filePath,
  initialCommitId = null,
  backToSnapshotLabel = null,
  aiBackend,
  diffFontSize = 12,
  diffLineWrap = false,
  dateFormat = 'relative',
  onChangeFile,
  onSelectCommitInGraph,
  onRestoreVersion,
  onNotify,
  onBackToSnapshot,
  onClose,
}) => {
  const allFiles = useMemo(() => getAllRepoFilePaths(repo), [repo]);
  const report = useMemo(() => getFileHistory(repo, filePath), [repo, filePath]);
  const headFiles = useMemo(() => getHeadFiles(repo), [repo]);

  const [selectedCommitId, setSelectedCommitId] = useState<string | null>(() => {
    if (initialCommitId && report.entries.some((e) => e.commit.id === initialCommitId)) {
      return initialCommitId;
    }
    return report.entries[0]?.commit.id ?? null;
  });
  const [inspectMode, setInspectMode] = useState<InspectMode>('commit-diff');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummaries, setAiSummaries] = useState<Record<string, FileHistoryAiSummaryResponse>>({});

  useEffect(() => {
    if (initialCommitId && report.entries.some((e) => e.commit.id === initialCommitId)) {
      setSelectedCommitId(initialCommitId);
      return;
    }
    setSelectedCommitId(report.entries[0]?.commit.id ?? null);
  }, [filePath, initialCommitId, report.entries]);

  const activeEntry =
    report.entries.find((e) => e.commit.id === selectedCommitId) ?? report.entries[0] ?? null;

  const activeAiSummary = aiSummaries[filePath] ?? null;

  const activeDiff = useMemo(() => {
    if (!activeEntry) return null;
    if (inspectMode === 'vs-head') {
      const headText = headFiles[filePath] ?? '';
      return computeFileDiff(
        filePath,
        activeEntry.newContent,
        headText,
        activeEntry.newContent === '' ? 'added' : headText === '' ? 'deleted' : 'modified',
        3
      );
    }
    return computeFileDiff(
      filePath,
      activeEntry.oldContent,
      activeEntry.newContent,
      activeEntry.status,
      3
    );
  }, [activeEntry, inspectMode, headFiles, filePath]);

  const handleAiSummarize = async () => {
    if (report.entries.length === 0) return;
    setAiLoading(true);
    try {
      const res = await requestAiFileHistorySummary({
        backend: aiBackend,
        path: filePath,
        entries: report.entries.map((e) => ({
          shortId: e.commit.shortId,
          date: new Date(e.commit.timestamp).toISOString().slice(0, 10),
          author: e.commit.author.name,
          status: e.status,
          additions: e.additions,
          deletions: e.deletions,
          summary: e.commit.summary,
          symbols: e.changedSymbols,
        })),
      });
      setAiSummaries((prev) => ({ ...prev, [filePath]: res }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to summarize file history.', false);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Top Header Bar */}
      <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-3 bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBackToSnapshot && backToSnapshotLabel ? (
            <button
              type="button"
              onClick={onBackToSnapshot}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-500/12 transition-colors shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="max-w-[140px] truncate">{backToSnapshotLabel}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#232A3C] transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Graph</span>
            </button>
          )}

          <div className="h-4 w-px bg-[var(--border-subtle)] shrink-0" />

          <History className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            File History
          </span>

          {/* Quick File Switcher */}
          <select
            value={filePath}
            onChange={(e) => onChangeFile(e.target.value)}
            aria-label="Select file to view history"
            className="h-7 max-w-[280px] px-2 text-xs font-mono rounded-md bg-white dark:bg-[#1C2231] border border-[#CBD5E1] dark:border-[#323C52] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-500 truncate"
          >
            {allFiles.map((fp) => (
              <option key={fp} value={fp}>
                {fp}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Inspect Mode Switcher */}
          <div className="flex items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-[#1F2534] border border-[#CBD5E1] dark:border-[#2E364A]">
            {(
              [
                { id: 'commit-diff', label: 'Commit Diff' },
                { id: 'vs-head', label: 'vs HEAD' },
                { id: 'snapshot', label: 'Snapshot' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInspectMode(tab.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  inspectMode === tab.id
                    ? 'bg-white dark:bg-[#2B3347] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={aiLoading || report.entries.length === 0}
            onClick={handleAiSummarize}
            className="flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium bg-slate-900 dark:bg-teal-500/18 text-white dark:text-teal-200 border border-slate-800 dark:border-teal-500/45 hover:bg-slate-800 dark:hover:bg-teal-500/28 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Bot className="w-3.5 h-3.5" />
            )}
            <span>{aiLoading ? 'Summarizing...' : 'AI Summarize'}</span>
          </button>
        </div>
      </div>

      {/* Summarized Overview Strip */}
      <div className="shrink-0 px-4 py-3 bg-[var(--surface-panel)] border-b border-[var(--border-subtle)] grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Revisions</div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
            {report.totalCommits} commit{report.totalCommits === 1 ? '' : 's'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {report.lastModifiedAt
              ? `Last touched ${formatDate(report.lastModifiedAt, dateFormat)}`
              : 'Untracked file'}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Line Churn</div>
          <div className="text-sm font-mono font-semibold tabular-nums mt-0.5">
            <span className="text-emerald-600 dark:text-emerald-400">+{report.totalAdditions}</span>{' '}
            <span className="text-rose-600 dark:text-rose-400">-{report.totalDeletions}</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {report.currentLineCount} lines in current tree
          </div>
        </div>

        <div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Users className="w-3 h-3" />
            <span>Contributors ({report.contributors.length})</span>
          </div>
          <div className="flex items-center gap-2 mt-1 overflow-hidden">
            {report.contributors.slice(0, 3).map((c) => (
              <div key={c.author.email || c.author.name} className="flex items-center gap-1 min-w-0">
                <span
                  style={{ backgroundColor: `${c.author.color}24`, color: c.author.color }}
                  className="w-5 h-5 rounded-full text-[10px] font-semibold flex items-center justify-center shrink-0"
                  title={`${c.author.name}: ${c.commits} commit(s), +${c.additions}/-${c.deletions}`}
                >
                  {c.author.initials}
                </span>
                <span className="text-[11px] text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                  {c.commits}
                </span>
              </div>
            ))}
            {report.contributors.length === 0 && (
              <span className="text-xs text-slate-400">—</span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {report.contributors[0]
              ? `Primary: ${report.contributors[0].author.name}`
              : 'No committed authors'}
          </div>
        </div>

        <div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Lifecycle &amp; Status</div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 capitalize">
            {report.workingStatus === 'clean'
              ? 'Clean vs HEAD'
              : report.workingStatus === 'both'
                ? 'Staged & Unstaged'
                : `${report.workingStatus} edits`}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {report.createdAt
              ? `Created ${formatDate(report.createdAt, dateFormat)}`
              : 'Not yet committed'}
          </div>
        </div>
      </div>

      {/* Optional AI Architectural Evolution Summary */}
      {activeAiSummary && (
        <div className="shrink-0 px-4 py-3 bg-teal-600/8 dark:bg-teal-500/10 border-b border-teal-500/30 text-xs space-y-2">
          <div className="flex items-center gap-2 font-semibold text-teal-800 dark:text-teal-200">
            <Bot className="w-3.5 h-3.5 shrink-0" />
            <span>AI File Evolution Summary</span>
          </div>
          <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
            {activeAiSummary.overview}
          </p>
          {activeAiSummary.evolutionHighlights.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
              {activeAiSummary.evolutionHighlights.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeAiSummary.stabilityNote}
          </div>
        </div>
      )}

      {/* Main Split Area: Left Revision Timeline + Right Diff / Snapshot */}
      {report.entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <FileCode2 className="w-8 h-8 text-slate-400 dark:text-slate-600 mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No committed history for <span className="font-mono">{filePath}</span> yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Stage and commit this file to start tracking its revision timeline.
          </p>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Timeline Column */}
          <div className="w-[330px] shrink-0 border-r border-[#CBD5E1] dark:border-[#262D3D] overflow-y-auto bg-[#F8FAFC]/50 dark:bg-[#141822]">
            <div className="px-3 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-[#E2E8F0] dark:border-[#222838] sticky top-0 bg-[#F8FAFC] dark:bg-[#141822] z-10">
              Commit Timeline ({report.entries.length})
            </div>

            <div className="divide-y divide-[#E2E8F0]/80 dark:divide-[#1E2433]">
              {report.entries.map((entry, idx) => {
                const isSelected = activeEntry?.commit.id === entry.commit.id;
                const glyphColor =
                  entry.status === 'added'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : entry.status === 'deleted'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400';
                const glyph = entry.status === 'added' ? 'A' : entry.status === 'deleted' ? 'D' : 'M';

                return (
                  <button
                    key={entry.commit.id}
                    type="button"
                    onClick={() => setSelectedCommitId(entry.commit.id)}
                    className={`w-full text-left px-3 py-2.5 transition-colors ${
                      isSelected
                        ? 'bg-teal-600/12 dark:bg-teal-500/15'
                        : 'hover:bg-slate-100 dark:hover:bg-[#1B2130]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`font-mono font-bold ${glyphColor}`}>{glyph}</span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {entry.commit.shortId}
                        </span>
                        {idx === 0 && (
                          <span className="font-mono text-[10px] text-teal-700 dark:text-teal-400">
                            latest
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums shrink-0">
                        {entry.additions > 0 && (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            +{entry.additions}
                          </span>
                        )}
                        {entry.additions > 0 && entry.deletions > 0 && ' '}
                        {entry.deletions > 0 && (
                          <span className="text-rose-600 dark:text-rose-400">-{entry.deletions}</span>
                        )}
                      </span>
                    </div>

                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-1 leading-snug line-clamp-2">
                      {entry.commit.summary}
                    </div>

                    {entry.changedSymbols.length > 0 && (
                      <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                        Changed: {entry.changedSymbols.join(', ')}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                      <span className="truncate">{entry.commit.author.name}</span>
                      <span className="tabular-nums shrink-0">
                        {formatDate(entry.commit.timestamp, dateFormat)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Revision Diff / Snapshot Column */}
          {activeEntry && (
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              {/* Selected Revision Context Bar */}
              <div className="shrink-0 px-4 py-2.5 bg-[#F8FAFC] dark:bg-[#171B26] border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                      {activeEntry.commit.shortId}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activeEntry.commit.summary}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                    <span>{activeEntry.commit.author.name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDate(activeEntry.commit.timestamp, dateFormat)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {inspectMode === 'vs-head'
                        ? `Diff from ${activeEntry.commit.shortId} to HEAD`
                        : inspectMode === 'snapshot'
                          ? `Full file at ${activeEntry.commit.shortId}`
                          : `${activeEntry.hunkCount} hunk${activeEntry.hunkCount === 1 ? '' : 's'}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectCommitInGraph(activeEntry.commit.id)}
                    className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-white dark:bg-[#202636] border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500/60 transition-colors whitespace-nowrap"
                  >
                    <GitCommitHorizontal className="w-3.5 h-3.5" />
                    <span>Show in Graph</span>
                  </button>
                  {activeEntry.status !== 'deleted' && (
                    <button
                      type="button"
                      onClick={() =>
                        onRestoreVersion(
                          filePath,
                          activeEntry.newContent,
                          activeEntry.commit.shortId
                        )
                      }
                      className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore Version</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Code / Diff Body */}
              {inspectMode === 'snapshot' ? (
                <div
                  style={{ fontSize: `${diffFontSize}px` }}
                  className="flex-1 overflow-auto font-mono leading-5 bg-white dark:bg-[#13161E]"
                >
                  {activeEntry.newContent.split('\n').map((line, i) => (
                    <div key={i} className="flex items-stretch hover:bg-slate-50 dark:hover:bg-[#191E2A]">
                      <span className="w-12 px-2 text-right text-[11px] tabular-nums text-slate-400 dark:text-slate-500 select-none shrink-0 border-r border-[#E2E8F0]/60 dark:border-[#242B3C]">
                        {i + 1}
                      </span>
                      <pre
                        className={`flex-1 px-3 text-slate-800 dark:text-slate-200 ${
                          diffLineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                        }`}
                      >
                        {line}
                      </pre>
                    </div>
                  ))}
                </div>
              ) : activeDiff && activeDiff.hunks.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 p-6">
                  {inspectMode === 'vs-head'
                    ? `No differences between ${activeEntry.commit.shortId} and current HEAD.`
                    : 'No line changes recorded in this revision.'}
                </div>
              ) : (
                <div
                  style={{ fontSize: `${diffFontSize}px` }}
                  className="flex-1 overflow-auto font-mono leading-5 bg-white dark:bg-[#13161E]"
                >
                  {activeDiff?.hunks.map((hunk) => (
                    <div key={hunk.id} className="border-b border-[#E2E8F0] dark:border-[#232A3A]">
                      <div
                        style={{ backgroundColor: 'var(--diff-hunk-bg)' }}
                        className="px-3 py-1 text-[11px] tabular-nums text-sky-700 dark:text-sky-300 border-b border-[#E2E8F0] dark:border-[#232A3A]"
                      >
                        {hunk.header}
                      </div>
                      {hunk.lines.map((line, idx) => {
                        const bg =
                          line.type === 'add'
                            ? 'var(--diff-add-bg)'
                            : line.type === 'delete'
                              ? 'var(--diff-del-bg)'
                              : undefined;
                        const gutterBg =
                          line.type === 'add'
                            ? 'var(--diff-add-gutter)'
                            : line.type === 'delete'
                              ? 'var(--diff-del-gutter)'
                              : undefined;
                        return (
                          <div
                            key={`${hunk.id}-${idx}`}
                            style={{ backgroundColor: bg }}
                            className="flex items-stretch"
                          >
                            <span
                              style={{ backgroundColor: gutterBg }}
                              className="w-11 px-2 text-right text-[11px] tabular-nums text-slate-400 dark:text-slate-500 select-none shrink-0 border-r border-[#E2E8F0]/60 dark:border-[#242B3C]"
                            >
                              {line.oldLineNo ?? ''}
                            </span>
                            <span
                              style={{ backgroundColor: gutterBg }}
                              className="w-11 px-2 text-right text-[11px] tabular-nums text-slate-400 dark:text-slate-500 select-none shrink-0 border-r border-[#E2E8F0]/60 dark:border-[#242B3C]"
                            >
                              {line.newLineNo ?? ''}
                            </span>
                            <span
                              className={`w-6 text-center select-none shrink-0 font-semibold ${
                                line.type === 'add'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : line.type === 'delete'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-slate-400'
                              }`}
                            >
                              {line.type === 'add' ? '+' : line.type === 'delete' ? '-' : ' '}
                            </span>
                            <pre
                              className={`flex-1 px-2 text-slate-800 dark:text-slate-200 ${
                                diffLineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                              }`}
                            >
                              {line.content}
                            </pre>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
