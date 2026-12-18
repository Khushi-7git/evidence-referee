import { Fragment } from 'react';
import { AlertCircle, FileSearch } from 'lucide-react';
import {
  computeTotalAiUsage,
  findQuoteRangeInTranscript,
  normalizeAiUsage,
  type InterviewTranscript,
} from '../lib/referee';
import { TagBadge } from './TagBadge';

interface TranscriptInspectorViewProps {
  transcripts: InterviewTranscript[];
  selectedTranscriptId: string | 'all';
  onSelectTranscript: (id: string) => void;
}

function renderHighlightedTranscript(transcript: InterviewTranscript) {
  const raw = transcript.transcript.replace(/\r\n/g, '\n');
  const ranges: Array<{ start: number; end: number }> = [];

  for (const finding of transcript.findings) {
    const range = findQuoteRangeInTranscript(finding.quote, raw);
    if (range) {
      ranges.push(range);
    }
  }

  if (ranges.length === 0) {
    return <span>{raw}</span>;
  }

  ranges.sort((a, b) => a.start - b.start);
  // Merge overlapping ranges
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of ranges) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start > prev.end) {
      merged.push({ ...r });
    } else {
      prev.end = Math.max(prev.end, r.end);
    }
  }

  const segments: Array<{ text: string; highlighted: boolean }> = [];
  let cursor = 0;
  for (const r of merged) {
    if (r.start > cursor) {
      segments.push({ text: raw.slice(cursor, r.start), highlighted: false });
    }
    segments.push({ text: raw.slice(r.start, r.end), highlighted: true });
    cursor = r.end;
  }
  if (cursor < raw.length) {
    segments.push({ text: raw.slice(cursor), highlighted: false });
  }

  return segments.map((seg, idx) =>
    seg.highlighted ? (
      <mark key={idx} className="bg-emerald-100 text-slate-950 rounded px-0.5">
        {seg.text}
      </mark>
    ) : (
      <Fragment key={idx}>{seg.text}</Fragment>
    ),
  );
}

export function TranscriptInspectorView({
  transcripts,
  selectedTranscriptId,
  onSelectTranscript,
}: TranscriptInspectorViewProps) {
  if (transcripts.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <FileSearch className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h3
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          No transcripts added yet
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
          Added transcripts appear here with verified verbatim quotes highlighted and any
          non-verbatim quotes listed separately as rejected.
        </p>
      </div>
    );
  }

  const activeTranscript =
    selectedTranscriptId === 'all'
      ? transcripts[0]
      : (transcripts.find((t) => t.id === selectedTranscriptId) ?? transcripts[0]);
  const activeUsage = normalizeAiUsage(activeTranscript.aiUsage);
  const totalUsage = computeTotalAiUsage(transcripts);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h3
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Raw Transcript: {activeTranscript.intervieweeName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified word-for-word quotes are highlighted in green below.
            </p>
            <div className="mt-1.5 text-xs text-slate-600 font-mono tabular-nums flex flex-wrap items-center gap-2">
              <span>
                AI calls: <strong className="text-slate-900">{activeUsage.calls}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Input: <strong className="text-slate-900">{activeUsage.inputTokens.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Output: <strong className="text-slate-900">{activeUsage.outputTokens.toLocaleString()}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Total tokens:{' '}
                <strong className="text-slate-900">{activeUsage.totalTokens.toLocaleString()}</strong>
              </span>
            </div>
          </div>

          {transcripts.length > 1 && (
            <div>
              <label htmlFor="transcript-select" className="sr-only">
                Select transcript to inspect
              </label>
              <select
                id="transcript-select"
                value={activeTranscript.id}
                onChange={(e) => onSelectTranscript(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                {transcripts.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.intervieweeName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <pre className="mt-4 whitespace-pre-wrap break-words font-sans text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-4">
          {renderHighlightedTranscript(activeTranscript)}
        </pre>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h4
            className="text-sm font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            AI Calls &amp; Tokens per Interview
          </h4>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            Session: {totalUsage.calls} {totalUsage.calls === 1 ? 'call' : 'calls'} ·{' '}
            {totalUsage.totalTokens.toLocaleString()} tokens
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-medium">Interviewee</th>
                <th className="py-2 px-3 font-medium text-right">AI Calls</th>
                <th className="py-2 px-3 font-medium text-right">Input Tokens</th>
                <th className="py-2 px-3 font-medium text-right">Output Tokens</th>
                <th className="py-2 pl-3 font-medium text-right">Total Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transcripts.map((t) => {
                const u = normalizeAiUsage(t.aiUsage);
                return (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2 pr-3 font-medium text-slate-900">{t.intervieweeName}</td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-700">
                      {u.calls}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600">
                      {u.inputTokens.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right text-slate-600">
                      {u.outputTokens.toLocaleString()}
                    </td>
                    <td className="py-2 pl-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                      {u.totalTokens.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h4
            className="text-sm font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Rejected Quotes (Code Verifier)
          </h4>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {activeTranscript.rejectedFindings.length} rejected
          </span>
        </div>

        {activeTranscript.rejectedFindings.length === 0 ? (
          <p className="text-xs text-slate-500">
            All quotes returned for {activeTranscript.intervieweeName} matched the transcript word
            for word.
          </p>
        ) : (
          <ul className="space-y-3">
            {activeTranscript.rejectedFindings.map((rej) => (
              <li
                key={rej.id}
                className="rounded-lg border border-rose-200 bg-rose-50/60 p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rose-800">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{rej.rejectionReason}</span>
                  </span>
                  <TagBadge tag={rej.tag} size="sm" />
                </div>
                <div className="text-slate-700">
                  <span className="font-medium">Proposed quote: </span>“{rej.quote || '(empty)'}”
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
