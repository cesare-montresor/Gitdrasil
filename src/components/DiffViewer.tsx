import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Columns2,
  FileEdit,
  History,
  List,
  Minus,
  Plus,
  Save,
  Undo2,
} from 'lucide-react';
import { computeFileDiff } from '../git/diff';
import { ActiveDiffRequest } from './RightInspector';

interface DiffViewerProps {
  request: ActiveDiffRequest;
  onClose: () => void;
  onStageFile?: (path: string) => void;
  onUnstageFile?: (path: string) => void;
  onStageHunk?: (path: string, hunkIndex: number) => void;
  onUnstageHunk?: (path: string, hunkIndex: number) => void;
  onDiscardHunk?: (path: string, hunkIndex: number) => void;
  onSaveWorkingFile?: (path: string, content: string) => void;
  onOpenFileHistory?: (path: string) => void;
  defaultDiffMode?: 'unified' | 'split';
  diffFontSize?: 12 | 13 | 14;
  diffLineWrap?: boolean;
}

export const DiffViewer: React.FC<DiffViewerProps> = ({
  request,
  onClose,
  onStageFile,
  onUnstageFile,
  onStageHunk,
  onUnstageHunk,
  onDiscardHunk,
  onSaveWorkingFile,
  onOpenFileHistory,
  defaultDiffMode = 'unified',
  diffFontSize = 12,
  diffLineWrap = false,
}) => {
  const [viewMode, setViewMode] = useState<'unified' | 'split' | 'edit'>(
    request.source === 'working-file' && request.oldContent === request.newContent
      ? 'edit'
      : defaultDiffMode
  );
  const [draftText, setDraftText] = useState(request.newContent);

  useEffect(() => {
    setDraftText(request.newContent);
    if (request.source === 'working-file' && request.oldContent === request.newContent) {
      setViewMode('edit');
    } else if (viewMode === 'edit' && !request.editable) {
      setViewMode(defaultDiffMode);
    }
  }, [request.path, request.newContent, request.oldContent, request.source, request.editable, defaultDiffMode]);

  useEffect(() => {
    setViewMode((cur) => (cur === 'edit' ? cur : defaultDiffMode));
  }, [defaultDiffMode]);

  const diff = computeFileDiff(
    request.path,
    request.oldContent,
    request.newContent,
    request.status,
    3
  );

  const isDirtyDraft = draftText !== request.newContent;
  const sourceLabel =
    request.source === 'unstaged'
      ? 'Unstaged Changes'
      : request.source === 'staged'
        ? 'Staged Changes'
        : request.source === 'commit'
          ? `Commit ${request.commitId?.slice(0, 7) ?? ''}`
          : request.source === 'stash'
            ? 'Stash Diff'
            : request.source === 'pr'
              ? 'Pull Request Diff'
              : 'Working Tree File';

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Diff Header Bar */}
      <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-3 bg-[var(--surface-sidebar)] border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#232A3C] transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Graph</span>
          </button>

          <div className="h-4 w-px bg-[#CBD5E1] dark:bg-[#2E364A] shrink-0" />

          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {request.path}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            · {sourceLabel}
          </span>
          <span className="font-mono text-xs tabular-nums whitespace-nowrap shrink-0">
            <span className="text-emerald-600 dark:text-emerald-400">+{diff.additions}</span>{' '}
            <span className="text-rose-600 dark:text-rose-400">-{diff.deletions}</span>
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenFileHistory && (
            <button
              type="button"
              onClick={() => onOpenFileHistory(request.path)}
              title={`View summarized Git history for ${request.path}`}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-white dark:bg-[#1E2433] border border-[#CBD5E1] dark:border-[#323C52] text-slate-700 dark:text-slate-200 hover:border-teal-500/60 transition-colors whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>File History</span>
            </button>
          )}

          {/* Segmented View Switcher */}
          <div className="flex items-center p-0.5 rounded-md bg-slate-200/80 dark:bg-[#1F2534] border border-[#CBD5E1] dark:border-[#2E364A]">
            <button
              type="button"
              onClick={() => setViewMode('unified')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                viewMode === 'unified'
                  ? 'bg-white dark:bg-[#2B3347] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <List className="w-3 h-3" />
              <span>Unified</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                viewMode === 'split'
                  ? 'bg-white dark:bg-[#2B3347] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Columns2 className="w-3 h-3" />
              <span>Split</span>
            </button>
            {request.editable && (
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                  viewMode === 'edit'
                    ? 'bg-white dark:bg-[#2B3347] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FileEdit className="w-3 h-3" />
                <span>Edit File</span>
              </button>
            )}
          </div>

          {request.source === 'unstaged' && onStageFile && (
            <button
              type="button"
              onClick={() => onStageFile(request.path)}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Stage File</span>
            </button>
          )}

          {request.source === 'staged' && onUnstageFile && (
            <button
              type="button"
              onClick={() => onUnstageFile(request.path)}
              className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap"
            >
              <Minus className="w-3.5 h-3.5" />
              <span>Unstage File</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {viewMode === 'edit' && request.editable ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="shrink-0 px-4 py-2 bg-[#F8FAFC] dark:bg-[#191E2A] border-b border-[#E2E8F0] dark:border-[#242B3C] flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Editing working directory file directly — saving updates WIP status and diffs immediately.
            </span>
            <button
              type="button"
              disabled={!isDirtyDraft}
              onClick={() => {
                onSaveWorkingFile?.(request.path, draftText);
                setViewMode('unified');
              }}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                isDirtyDraft
                  ? 'bg-teal-600 hover:bg-teal-700 text-white'
                  : 'bg-slate-200 dark:bg-[#232A3C] text-slate-400 cursor-not-allowed'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Changes</span>
            </button>
          </div>
          <textarea
            aria-label={`Edit ${request.path}`}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            spellCheck={false}
            style={{ fontSize: `${diffFontSize}px` }}
            className="flex-1 w-full p-4 font-mono leading-6 bg-white dark:bg-[#13161E] text-slate-900 dark:text-slate-100 focus:outline-none resize-none"
          />
        </div>
      ) : diff.hunks.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No line differences in {request.path}
          </p>
          {request.editable && (
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className="mt-3 px-3 py-1.5 rounded-md text-xs font-medium bg-teal-600 hover:bg-teal-700 text-white"
            >
              Edit file in working tree
            </button>
          )}
        </div>
      ) : viewMode === 'unified' ? (
        <div
          style={{ fontSize: `${diffFontSize}px` }}
          className="flex-1 overflow-auto font-mono leading-5"
        >
          {diff.hunks.map((hunk, hunkIdx) => (
            <div key={hunk.id} className="border-b border-[#E2E8F0] dark:border-[#232A3A]">
              {/* Hunk Header with Hunk-Level Actions */}
              <div
                style={{ backgroundColor: 'var(--diff-hunk-bg)' }}
                className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] text-sky-700 dark:text-sky-300 border-b border-[#E2E8F0] dark:border-[#232A3A] sticky top-0 z-10 backdrop-blur-sm"
              >
                <span className="tabular-nums">{hunk.header}</span>
                <div className="flex items-center gap-1.5 font-sans">
                  {request.source === 'unstaged' && onDiscardHunk && (
                    <button
                      type="button"
                      onClick={() => onDiscardHunk(request.path, hunkIdx)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-500/14 text-rose-700 dark:text-rose-300 hover:bg-rose-500/24 transition-colors"
                    >
                      <Undo2 className="w-3 h-3" />
                      <span>Discard Hunk</span>
                    </button>
                  )}
                  {request.source === 'unstaged' && onStageHunk && (
                    <button
                      type="button"
                      onClick={() => onStageHunk(request.path, hunkIdx)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Stage Hunk</span>
                    </button>
                  )}
                  {request.source === 'staged' && onUnstageHunk && (
                    <button
                      type="button"
                      onClick={() => onUnstageHunk(request.path, hunkIdx)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                    >
                      <Minus className="w-3 h-3" />
                      <span>Unstage Hunk</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Hunk Lines */}
              <div>
                {hunk.lines.map((line, lIdx) => {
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
                      key={`${hunk.id}-${lIdx}`}
                      style={{ backgroundColor: bg }}
                      className="flex items-stretch hover:brightness-105"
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
                          diffLineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-visible'
                        }`}
                      >
                        {line.content}
                      </pre>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Split Side-by-Side Diff View */
        <div
          style={{ fontSize: `${diffFontSize}px` }}
          className="flex-1 overflow-auto font-mono leading-5"
        >
          {diff.hunks.map((hunk) => {
            // Pair delete + add lines side-by-side
            const pairs: {
              left: { no: number | null; text: string; kind: 'context' | 'delete' | 'empty' };
              right: { no: number | null; text: string; kind: 'context' | 'add' | 'empty' };
            }[] = [];

            let i = 0;
            while (i < hunk.lines.length) {
              const cur = hunk.lines[i];
              if (cur.type === 'context') {
                pairs.push({
                  left: { no: cur.oldLineNo, text: cur.content, kind: 'context' },
                  right: { no: cur.newLineNo, text: cur.content, kind: 'context' },
                });
                i++;
              } else {
                const dels = [];
                const adds = [];
                while (i < hunk.lines.length && hunk.lines[i].type === 'delete') {
                  dels.push(hunk.lines[i]);
                  i++;
                }
                while (i < hunk.lines.length && hunk.lines[i].type === 'add') {
                  adds.push(hunk.lines[i]);
                  i++;
                }
                const maxLen = Math.max(dels.length, adds.length);
                for (let k = 0; k < maxLen; k++) {
                  const d = dels[k];
                  const a = adds[k];
                  pairs.push({
                    left: d
                      ? { no: d.oldLineNo, text: d.content, kind: 'delete' }
                      : { no: null, text: '', kind: 'empty' },
                    right: a
                      ? { no: a.newLineNo, text: a.content, kind: 'add' }
                      : { no: null, text: '', kind: 'empty' },
                  });
                }
              }
            }

            return (
              <div key={hunk.id} className="border-b border-[#E2E8F0] dark:border-[#232A3A]">
                <div
                  style={{ backgroundColor: 'var(--diff-hunk-bg)' }}
                  className="px-3 py-1 text-[11px] tabular-nums text-sky-700 dark:text-sky-300 border-b border-[#E2E8F0] dark:border-[#232A3A]"
                >
                  {hunk.header}
                </div>
                {pairs.map((pair, pIdx) => (
                  <div key={`${hunk.id}-sp-${pIdx}`} className="grid grid-cols-2 divide-x divide-[#E2E8F0] dark:divide-[#262D3D]">
                    <div
                      style={{
                        backgroundColor:
                          pair.left.kind === 'delete' ? 'var(--diff-del-bg)' : undefined,
                      }}
                      className={`flex min-w-0 ${pair.left.kind === 'empty' ? 'bg-slate-50/70 dark:bg-[#171B25]' : ''}`}
                    >
                      <span className="w-10 px-1.5 text-right text-[11px] tabular-nums text-slate-400 select-none shrink-0 border-r border-[#E2E8F0]/60 dark:border-[#242B3C]">
                        {pair.left.no ?? ''}
                      </span>
                      <pre
                        className={`flex-1 px-2 text-slate-800 dark:text-slate-200 ${
                          diffLineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-hidden text-ellipsis'
                        }`}
                      >
                        {pair.left.text}
                      </pre>
                    </div>
                    <div
                      style={{
                        backgroundColor:
                          pair.right.kind === 'add' ? 'var(--diff-add-bg)' : undefined,
                      }}
                      className={`flex min-w-0 ${pair.right.kind === 'empty' ? 'bg-slate-50/70 dark:bg-[#171B25]' : ''}`}
                    >
                      <span className="w-10 px-1.5 text-right text-[11px] tabular-nums text-slate-400 select-none shrink-0 border-r border-[#E2E8F0]/60 dark:border-[#242B3C]">
                        {pair.right.no ?? ''}
                      </span>
                      <pre
                        className={`flex-1 px-2 text-slate-800 dark:text-slate-200 ${
                          diffLineWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-hidden text-ellipsis'
                        }`}
                      >
                        {pair.right.text}
                      </pre>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
