import { CheckCircle2, MinusCircle } from 'lucide-react';
import {
  computeTotalAiUsage,
  doesTranscriptSupportAssumption,
  normalizeAiUsage,
  type InterviewTranscript,
} from '../lib/referee';

interface InterviewRosterProps {
  transcripts: InterviewTranscript[];
  selectedTranscriptId: string | 'all';
  onSelectTranscript: (id: string | 'all') => void;
}

export function InterviewRoster({
  transcripts,
  selectedTranscriptId,
  onSelectTranscript,
}: InterviewRosterProps) {
  const totalUsage = computeTotalAiUsage(transcripts);

  return (
    <section aria-labelledby="roster-heading" className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2
          id="roster-heading"
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Interviewees ({transcripts.length})
        </h2>
        {selectedTranscriptId !== 'all' && transcripts.length > 0 && (
          <button
            type="button"
            onClick={() => onSelectTranscript('all')}
            className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
          >
            Show all
          </button>
        )}
      </div>

      {transcripts.length === 0 ? (
        <p className="text-xs text-slate-500">
          No interviews added yet. Each analyzed transcript will appear here with its support verdict
          and AI usage.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-slate-200 border-t border-slate-200">
            {transcripts.map((t) => {
              const supports = doesTranscriptSupportAssumption(t);
              const strongCount = t.findings.filter((f) => f.tag === 'Strong').length;
              const weakCount = t.findings.filter((f) => f.tag === 'Weak').length;
              const discountedCount = t.findings.filter((f) => f.tag === 'Discounted').length;
              const usage = normalizeAiUsage(t.aiUsage);
              const isSelected = selectedTranscriptId === t.id;

              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTranscript(isSelected ? 'all' : t.id)}
                    className={`w-full text-left py-3 px-2 -mx-2 rounded-lg transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {t.intervieweeName}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-1.5">
                        <span>{strongCount} Strong</span>
                        <span aria-hidden="true">·</span>
                        <span>{weakCount} Weak</span>
                        <span aria-hidden="true">·</span>
                        <span>{discountedCount} Disc.</span>
                        {t.rejectedFindings.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-rose-700">{t.rejectedFindings.length} Rejected</span>
                          </>
                        )}
                      </div>
                      <div
                        data-testid={`roster-usage-${t.id}`}
                        className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums"
                      >
                        {usage.calls} {usage.calls === 1 ? 'AI call' : 'AI calls'} ·{' '}
                        {usage.totalTokens.toLocaleString()} tokens
                        {usage.calls === 0 ? ' (cached)' : ''}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                        supports ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {supports ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Supports</span>
                        </>
                      ) : (
                        <>
                          <MinusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>No Strong</span>
                        </>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div
            data-testid="roster-total-usage"
            className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between gap-2 text-xs text-slate-600 font-mono tabular-nums"
          >
            <span>Interview AI Total</span>
            <span className="font-semibold text-slate-900">
              {totalUsage.calls} {totalUsage.calls === 1 ? 'call' : 'calls'} ·{' '}
              {totalUsage.totalTokens.toLocaleString()} tokens
            </span>
          </div>
        </>
      )}
    </section>
  );
}
