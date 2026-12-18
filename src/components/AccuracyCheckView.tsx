import { CheckCircle2, ClipboardCheck, Eye, EyeOff, RotateCcw, Scale } from 'lucide-react';
import {
  computeAccuracyReport,
  type EvidenceTag,
  type InterviewTranscript,
} from '../lib/referee';
import { TagBadge } from './TagBadge';

interface AccuracyCheckViewProps {
  transcripts: InterviewTranscript[];
  userLabels: Record<string, EvidenceTag>;
  isRevealed: boolean;
  onSetLabel: (findingId: string, tag: EvidenceTag) => void;
  onToggleReveal: (revealed: boolean) => void;
  onClearLabels: () => void;
  onLoadSample: () => void;
  onJumpToComposer: () => void;
}

const TAG_OPTIONS: EvidenceTag[] = ['Strong', 'Weak', 'Discounted'];

export function AccuracyCheckView({
  transcripts,
  userLabels,
  isRevealed,
  onSetLabel,
  onToggleReveal,
  onClearLabels,
  onLoadSample,
  onJumpToComposer,
}: AccuracyCheckViewProps) {
  const report = computeAccuracyReport(transcripts, userLabels);

  const allFindings = transcripts.flatMap((t) => t.findings);

  if (transcripts.length === 0 || allFindings.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Scale className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h3
          className="text-base font-semibold text-slate-900"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          No quotes available for accuracy check
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto mt-1 mb-4">
          Analyze at least one transcript or load the 5-interview sample set, then label quotes
          blindly to measure how often the AI&apos;s original tags match your judgment.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onLoadSample}
            className="px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors cursor-pointer"
          >
            Load sample
          </button>
          <button
            type="button"
            onClick={onJumpToComposer}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Paste First Transcript
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section
        aria-labelledby="accuracy-heading"
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="max-w-xl">
            <h2
              id="accuracy-heading"
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Accuracy Check: Blind Self-Labeling
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Label each extracted quote yourself while AI tags stay hidden, then compare how
              often the AI&apos;s original tag matches yours.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {report.labeledCount > 0 && (
              <button
                type="button"
                onClick={onClearLabels}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Labels</span>
              </button>
            )}

            <button
              type="button"
              data-testid="accuracy-compare-btn"
              disabled={report.labeledCount === 0}
              onClick={() => onToggleReveal(!isRevealed)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:bg-slate-300 disabled:cursor-not-allowed"
            >
              {isRevealed ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hide AI Comparison</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Compare with AI ({report.labeledCount}/{report.totalQuotes})
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-600 font-mono tabular-nums">
            Progress: <span className="font-semibold text-slate-900">{report.labeledCount}</span>{' '}
            of <span className="font-semibold text-slate-900">{report.totalQuotes}</span> quotes
            labeled
          </div>

          <div className="text-slate-500">
            {isRevealed
              ? 'Comparing your labels against each quote’s original AI tag.'
              : 'AI original tags are hidden until you click Compare with AI.'}
          </div>
        </div>

        {isRevealed && (
          <div
            data-testid="accuracy-summary-results"
            className="mt-5 pt-5 border-t border-slate-200 space-y-5"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-slate-500">AI Match Rate</div>
                <div
                  data-testid="accuracy-match-rate"
                  className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                    report.matchRatePercent >= 80
                      ? 'text-emerald-700'
                      : report.matchRatePercent >= 60
                        ? 'text-amber-700'
                        : 'text-rose-700'
                  }`}
                >
                  {report.matchRatePercent}%
                </div>
                <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                  {report.matchesCount} of {report.labeledCount} matched
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Exact Matches</div>
                <div
                  data-testid="accuracy-matches-count"
                  className="mt-1 text-2xl font-semibold text-emerald-700 font-mono tabular-nums"
                >
                  {report.matchesCount}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">Matched AI original tag</div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Mismatches</div>
                <div
                  data-testid="accuracy-mismatch-count"
                  className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                    report.mismatchCount > 0 ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {report.mismatchCount}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">Disagreed with AI original</div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Unlabeled</div>
                <div className="mt-1 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                  {report.unlabeledCount}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">Excluded from rate</div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3
                  className="text-sm font-semibold text-slate-900"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Mismatches ({report.mismatches.length})
                </h3>
                <span className="text-xs text-slate-500">
                  Your label vs AI&apos;s original classification
                </span>
              </div>

              {report.mismatches.length === 0 ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-4 text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  <span>
                    100% agreement on all {report.labeledCount} labeled{' '}
                    {report.labeledCount === 1 ? 'quote' : 'quotes'}—no mismatches found.
                  </span>
                </div>
              ) : (
                <ul data-testid="accuracy-mismatches-list" className="space-y-3">
                  {report.mismatches.map((mismatch) => (
                    <li
                      key={mismatch.findingId}
                      className="rounded-lg border border-rose-200 bg-rose-50/40 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {mismatch.intervieweeName}
                        </span>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-slate-600 font-medium">Yours:</span>
                          <TagBadge tag={mismatch.userTag} size="sm" />
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-600 font-medium">AI original:</span>
                          <TagBadge tag={mismatch.aiOriginalTag} size="sm" />
                        </div>
                      </div>

                      <div className="text-xs text-slate-600">
                        <span className="font-medium text-slate-800">Question: </span>
                        {mismatch.question}
                      </div>

                      <blockquote className="bg-white border border-slate-200 rounded-md px-3 py-2 text-sm text-slate-900">
                        “{mismatch.quote}”
                      </blockquote>

                      <p className="text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">AI Original Rationale: </span>
                        {mismatch.aiReason}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section aria-label="Self-label quotes" className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3
            className="text-sm font-semibold text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Quotes to Label ({allFindings.length})
          </h3>
          <span className="text-xs text-slate-500">
            Select Strong, Weak, or Discounted for each quote
          </span>
        </div>

        {allFindings.map((finding, idx) => {
          const picked = userLabels[finding.id];
          const isMatch = picked && picked === finding.originalTag;

          return (
            <article
              key={finding.id}
              data-testid={`accuracy-quote-${finding.id}`}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    #{idx + 1}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-900">{finding.intervieweeName}</span>
                  {isRevealed && picked && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          isMatch ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {isMatch
                          ? `Matched AI original (${finding.originalTag})`
                          : `Mismatch · AI original: ${finding.originalTag}`}
                      </span>
                    </>
                  )}
                </div>

                {isRevealed && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-slate-500">AI original:</span>
                    <TagBadge tag={finding.originalTag} size="sm" />
                  </div>
                )}
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500 mb-0.5">Interviewer Question</div>
                <p className="text-sm font-medium text-slate-900">{finding.question}</p>
              </div>

              <blockquote className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-sm text-slate-900 leading-relaxed">
                “{finding.quote}”
              </blockquote>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                  <ClipboardCheck className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <span>Your label:</span>
                </span>

                <div
                  role="group"
                  aria-label={`Select your label for quote ${idx + 1} by ${finding.intervieweeName}`}
                  className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                >
                  {TAG_OPTIONS.map((tagOption) => {
                    const isSelected = picked === tagOption;
                    return (
                      <button
                        key={tagOption}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onSetLabel(finding.id, tagOption)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        {tagOption}
                      </button>
                    );
                  })}
                </div>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
