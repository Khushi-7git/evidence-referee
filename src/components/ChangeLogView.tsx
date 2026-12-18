import { ArrowRight, History } from 'lucide-react';
import type { TagChangeLogEntry } from '../lib/referee';
import { TagBadge } from './TagBadge';

interface ChangeLogViewProps {
  entries: TagChangeLogEntry[];
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function ChangeLogView({ entries }: ChangeLogViewProps) {
  if (entries.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <History className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h3
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          No tag changes logged yet
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto mt-1">
          Whenever you override an AI evidence tag on a verified quote, your reason and before/after
          tags are permanently recorded here.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
        <div>
          <h3
            className="text-base font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Tag Change Audit Log
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Every manual tag override requires a documented reason.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-4 whitespace-nowrap">Time</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Interviewee</th>
              <th className="py-2.5 px-4 whitespace-nowrap">Tag Change</th>
              <th className="py-2.5 px-4">Quote &amp; Logged Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm">
            {entries.map((entry) => (
              <tr key={entry.id} className="hover:bg-slate-50/70 align-top">
                <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                  {formatTimestamp(entry.timestamp)}
                </td>
                <td className="py-3 px-4 text-xs font-semibold text-slate-900 whitespace-nowrap">
                  {entry.intervieweeName}
                </td>
                <td className="py-3 px-4 whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <TagBadge tag={entry.fromTag} size="sm" />
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <TagBadge tag={entry.toTag} size="sm" />
                  </div>
                </td>
                <td className="py-3 px-4 min-w-[260px]">
                  <div className="text-xs text-slate-500 italic mb-1">“{entry.quoteSnippet}”</div>
                  <div className="text-xs text-slate-900 font-medium">{entry.reason}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
