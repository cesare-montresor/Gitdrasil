import React, { useEffect, useRef, useState } from 'react';
import { Terminal as TerminalIcon, Trash2, X } from 'lucide-react';
import { RepoState, TerminalEntry } from '../git/types';

interface GitTerminalProps {
  repo: RepoState;
  entries: TerminalEntry[];
  onExecute: (cmd: string) => void;
  onClear: () => void;
  onClose: () => void;
  fontSize?: 12 | 13 | 14;
  shellName?: 'zsh' | 'bash' | 'fish' | 'pwsh';
}

export const GitTerminal: React.FC<GitTerminalProps> = ({
  repo,
  entries,
  onExecute,
  onClear,
  onClose,
  fontSize = 12,
  shellName = 'zsh',
}) => {
  const [input, setInput] = useState('');
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const branchLabel =
    repo.head.type === 'branch' ? repo.head.ref : repo.head.commitId.slice(0, 7);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    if (trimmed === 'clear') {
      onClear();
    } else {
      onExecute(trimmed);
    }
    setInput('');
    setHistoryIdx(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const cmds = entries.map((en) => en.command);
    if (e.key === 'ArrowUp' && cmds.length > 0) {
      e.preventDefault();
      const nextIdx = historyIdx === -1 ? cmds.length - 1 : Math.max(0, historyIdx - 1);
      setHistoryIdx(nextIdx);
      setInput(cmds[nextIdx]);
    } else if (e.key === 'ArrowDown' && historyIdx !== -1) {
      e.preventDefault();
      if (historyIdx >= cmds.length - 1) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const nextIdx = historyIdx + 1;
        setHistoryIdx(nextIdx);
        setInput(cmds[nextIdx]);
      }
    }
  };

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      style={{ fontSize: `${fontSize}px` }}
      className="h-52 shrink-0 flex flex-col bg-[#0F1219] text-slate-200 border-t border-[#CBD5E1] dark:border-[#2A3245] font-mono"
    >
      {/* Terminal Header */}
      <div className="shrink-0 h-8 px-3 flex items-center justify-between bg-[#161B26] border-b border-[#262E40] font-sans">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <TerminalIcon className="w-3.5 h-3.5 text-teal-400" />
          <span className="font-semibold">Git Terminal</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-[11px] text-teal-400">{shellName}</span>
          <span className="text-slate-500">·</span>
          <span className="font-mono text-[11px] text-slate-400">
            {repo.name} ({branchLabel})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            title="Clear terminal"
            className="p-1 rounded hover:bg-[#232B3D] text-slate-400 hover:text-slate-100"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            title="Hide terminal"
            className="p-1 rounded hover:bg-[#232B3D] text-slate-400 hover:text-slate-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Output */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2 leading-5">
        <div className="text-slate-500 text-[11px]">
          Interactive Git CLI synced live with the commit graph. Type{' '}
          <span className="text-teal-400">git status</span>,{' '}
          <span className="text-teal-400">git log</span>,{' '}
          <span className="text-teal-400">git merge fix/scheduler-backoff</span>, or{' '}
          <span className="text-teal-400">help</span>.
        </div>

        {entries.map((entry) => (
          <div key={entry.id} className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="text-teal-400 shrink-0">{repo.name}</span>
              <span className="text-sky-400 shrink-0">({branchLabel})</span>
              <span className="text-slate-500 shrink-0">$</span>
              <span className="text-slate-100">{entry.command}</span>
            </div>
            {entry.output && (
              <pre
                className={`whitespace-pre-wrap pl-3 ${
                  entry.isError ? 'text-rose-400' : 'text-slate-300'
                }`}
              >
                {entry.output}
              </pre>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Prompt Input */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 flex items-center gap-2 px-3 py-2 bg-[#121620] border-t border-[#1F2636]"
      >
        <span className="text-teal-400 shrink-0">{repo.name}</span>
        <span className="text-sky-400 shrink-0">({branchLabel})</span>
        <span className="text-slate-500 shrink-0">$</span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="git status"
          autoFocus
          className="flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 focus:outline-none"
        />
      </form>
    </div>
  );
};
